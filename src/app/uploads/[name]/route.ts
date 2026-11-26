/**
 * GET/HEAD /uploads/<storedName>: an uploaded file, for signed-in users only.
 *
 * src/proxy.ts doesn't run here (its matcher skips paths with a dot), so this route checks the
 * session itself. Videos are sent in byte ranges (206) so players can seek without downloading
 * the whole file; Content-Type comes from the type sniffed at upload, never from the browser,
 * and `nosniff` stops a browser guessing another one.
 */
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { statStoredFile, storedFilePath } from "@/app/api/admin/uploads/storage";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  contentDisposition,
  etagMatches,
  ifRangeAllows,
  parseRange,
  typeOfStoredName,
  uploadEtag,
} from "@/lib/uploads";

type Params = { params: Promise<{ name: string }> };

function plain(status: number, message: string, headers: Record<string, string> = {}) {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "private, no-store",
      ...headers,
    },
  });
}

async function serve(request: Request, { params }: Params, withBody: boolean) {
  const session = await auth();
  if (!session?.user?.id) return plain(401, "Sign in to open this file.");

  const { name } = await params;
  const type = typeOfStoredName(name);
  if (!type) return plain(404, "Not found");

  const [record, file] = await Promise.all([
    prisma.upload.findUnique({ where: { storedName: name }, select: { originalName: true } }),
    statStoredFile(name),
  ]);
  if (!record || !file) return plain(404, "Not found");

  const etag = uploadEtag(file.size, file.modified.getTime());
  const headers: Record<string, string> = {
    "Content-Type": type.contentType,
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": contentDisposition(type, record.originalName),
    "Accept-Ranges": "bytes",
    ETag: etag,
    "Last-Modified": file.modified.toUTCString(),
    // Only this browser may keep a copy; the files never change under the same name.
    "Cache-Control": "private, max-age=3600",
  };

  const ifNoneMatch = request.headers.get("if-none-match");
  const ifModifiedSince = request.headers.get("if-modified-since");
  const notModified = ifNoneMatch
    ? etagMatches(ifNoneMatch, etag)
    : ifModifiedSince !== null &&
      Number.isFinite(Date.parse(ifModifiedSince)) &&
      Math.floor(file.modified.getTime() / 1000) <= Math.floor(Date.parse(ifModifiedSince) / 1000);
  if (notModified) return new Response(null, { status: 304, headers });

  const range = ifRangeAllows(request.headers.get("if-range"), etag, file.modified)
    ? parseRange(request.headers.get("range"), file.size)
    : ({ kind: "full" } as const);

  if (range.kind === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: { ...headers, "Content-Range": `bytes */${file.size}` },
    });
  }

  const start = range.kind === "partial" ? range.start : 0;
  const end = range.kind === "partial" ? range.end : file.size - 1;
  const length = file.size === 0 ? 0 : end - start + 1;
  const status = range.kind === "partial" ? 206 : 200;
  const responseHeaders = {
    ...headers,
    "Content-Length": String(length),
    ...(range.kind === "partial" ? { "Content-Range": `bytes ${start}-${end}/${file.size}` } : {}),
  };

  if (!withBody || length === 0) return new Response(null, { status, headers: responseHeaders });

  // Streams from disk; stopping (a player seeking elsewhere) cancels the stream and closes the file.
  const stream = Readable.toWeb(
    createReadStream(storedFilePath(name), { start, end }),
  ) as unknown as ReadableStream<Uint8Array>;
  return new Response(stream, { status, headers: responseHeaders });
}

export function GET(request: Request, context: Params) {
  return serve(request, context, true);
}

export function HEAD(request: Request, context: Params) {
  return serve(request, context, false);
}
