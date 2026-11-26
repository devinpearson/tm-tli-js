/**
 * The uploads volume: streaming an upload to disk, reading and deleting stored files, and finding
 * where uploads are used. Server only (Node file system and Prisma). The rules (types, names,
 * sizes, ranges) are in src/lib/uploads.ts.
 *
 * Files live flat in UPLOADS_DIR (default ./uploads, /app/uploads in the Docker image, a named
 * volume in deploy/compose.yml). An upload is written to a hidden ".<random>.part" file first and
 * renamed to its stored name only once it's complete and accepted, so a stored name never points
 * at half a file.
 */
import { randomBytes } from "node:crypto";
import { mkdir, open, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";

import {
  collectUploadUses,
  formatBytes,
  isValidStoredName,
  newStoredName,
  PURPOSE_KINDS,
  SNIFF_BYTES,
  sniffUploadType,
  UPLOADS_PATH,
  type UploadPurpose,
  type UploadType,
  type UploadUse,
  unsupportedTypeMessage,
  uploadUrl,
} from "@/lib/uploads";

/** Where uploads are stored; read on every call so tests can point it at a temporary folder. */
export function uploadsDir(): string {
  // The ignore comments keep Turbopack's file tracing from copying the project into the build.
  const configured = process.env.UPLOADS_DIR;
  if (configured && path.isAbsolute(configured)) return configured;
  return path.join(/* turbopackIgnore: true */ process.cwd(), configured || "uploads");
}

/** The path of a stored file. Throws for anything that isn't a stored name (no traversal). */
export function storedFilePath(storedName: string): string {
  if (!isValidStoredName(storedName)) throw new Error("Not a stored upload name");
  return path.join(/* turbopackIgnore: true */ uploadsDir(), storedName);
}

/** A refusal with the HTTP status the route should answer. */
export class UploadError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type SavedUpload = { storedName: string; type: UploadType; sizeBytes: number };

function tooLarge(type: UploadType) {
  return new UploadError(
    413,
    `That file is too large: a ${type.label} can be at most ${formatBytes(type.maxBytes)}.`,
  );
}

/**
 * Streams a request body to the uploads folder, chunk by chunk (each write is awaited, so a fast
 * client can't make the server hold more than a chunk). The type is decided from the first
 * SNIFF_BYTES bytes before anything is kept, and the type's size limit is enforced as the bytes
 * arrive. On any failure the partial file is removed.
 */
export async function saveUploadStream(
  body: ReadableStream<Uint8Array>,
  options: { originalName: string; purpose: UploadPurpose; declaredLength?: number | null },
): Promise<SavedUpload> {
  const dir = uploadsDir();
  await mkdir(dir, { recursive: true });
  const tempPath = path.join(
    /* turbopackIgnore: true */ dir,
    `.${randomBytes(12).toString("hex")}.part`,
  );
  const file = await open(tempPath, "wx", 0o640);
  const reader = body.getReader();
  let closed = false;

  try {
    let header = new Uint8Array(0);
    let type: UploadType | null = null;
    let sizeBytes = 0;

    const decide = (bytes: Uint8Array) => {
      const sniffed = sniffUploadType(bytes, options.originalName);
      if (!sniffed || !PURPOSE_KINDS[options.purpose].includes(sniffed.kind)) {
        throw new UploadError(415, unsupportedTypeMessage(options.purpose, bytes));
      }
      if (options.declaredLength != null && options.declaredLength > sniffed.maxBytes) {
        throw tooLarge(sniffed);
      }
      return sniffed;
    };

    const write = async (chunk: Uint8Array) => {
      sizeBytes += chunk.byteLength;
      if (type && sizeBytes > type.maxBytes) throw tooLarge(type);
      await file.write(chunk);
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (type) {
        await write(value);
        continue;
      }
      // Collect the first bytes, then decide what the file is before keeping any of it.
      const joined = new Uint8Array(header.byteLength + value.byteLength);
      joined.set(header);
      joined.set(value, header.byteLength);
      header = joined;
      if (header.byteLength >= SNIFF_BYTES) {
        type = decide(header);
        await write(header);
      }
    }

    if (!type) {
      if (header.byteLength === 0) throw new UploadError(400, "The file is empty.");
      type = decide(header);
      await write(header);
    }

    await file.close();
    closed = true;
    const storedName = newStoredName(type);
    await rename(tempPath, path.join(/* turbopackIgnore: true */ dir, storedName));
    return { storedName, type, sizeBytes };
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (!closed) await file.close().catch(() => {});
    await unlink(tempPath).catch(() => {});
    throw error;
  }
}

/** Removes a stored file; a file that's already gone is fine. */
export async function removeStoredFile(storedName: string): Promise<void> {
  try {
    await unlink(storedFilePath(storedName));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

/** The stored file's size and modification time, or null when it isn't there. */
export async function statStoredFile(storedName: string) {
  try {
    const info = await stat(storedFilePath(storedName));
    return info.isFile() ? { size: info.size, modified: info.mtime } : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Every lesson and module URL that points at an upload, grouped by stored name. */
export async function findUploadUses(): Promise<Map<string, UploadUse[]>> {
  const { prisma } = await import("@/lib/prisma");
  const course = { select: { id: true, title: true } };
  const [lessons, modules] = await Promise.all([
    prisma.lesson.findMany({
      where: {
        OR: [
          { videoUrl: { contains: UPLOADS_PATH } },
          { captionsUrl: { contains: UPLOADS_PATH } },
          { resourceUrl: { contains: UPLOADS_PATH } },
        ],
      },
      select: {
        title: true,
        videoUrl: true,
        captionsUrl: true,
        resourceUrl: true,
        module: { select: { course } },
      },
    }),
    prisma.module.findMany({
      where: { resourceUrl: { contains: UPLOADS_PATH } },
      select: { title: true, resourceUrl: true, course },
    }),
  ]);
  return collectUploadUses(lessons, modules);
}

/** Every upload, newest first, with where it's used and who uploaded it. */
export async function listUploads() {
  const { prisma } = await import("@/lib/prisma");
  const [uploads, uses] = await Promise.all([
    prisma.upload.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { uploadedBy: { select: { name: true, email: true } } },
    }),
    findUploadUses(),
  ]);
  return uploads.map((upload) => ({
    id: upload.id,
    storedName: upload.storedName,
    originalName: upload.originalName,
    contentType: upload.contentType,
    sizeBytes: upload.sizeBytes,
    createdAt: upload.createdAt,
    uploadedBy: upload.uploadedBy?.name?.trim() || upload.uploadedBy?.email || null,
    url: uploadUrl(upload.storedName),
    uses: uses.get(upload.storedName) ?? [],
  }));
}

export type UploadListItem = Awaited<ReturnType<typeof listUploads>>[number];
