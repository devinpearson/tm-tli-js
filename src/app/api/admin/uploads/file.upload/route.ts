/**
 * POST /api/admin/uploads/file.upload?for=video|captions|file — an admin uploads one file.
 *
 * The body is the file itself (not multipart), streamed to disk by saveUploadStream; the
 * original name comes URI-encoded in `X-Upload-Name`. That custom header also makes a cross-site
 * form post impossible (it would need a CORS preflight this route never allows).
 *
 * Why the dot in the path: src/proxy.ts runs on every path without one, and when the proxy runs,
 * Next.js copies the request body into memory for it and cuts it off at 10 MB
 * (experimental.proxyClientMaxBodySize). A path with a dot is outside the proxy's matcher, so the
 * body reaches this handler as a stream. This handler checks the admin itself (requireAdmin).
 */
import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  cleanOriginalName,
  formatBytes,
  maxBytesFor,
  parsePurpose,
  uploadSummary,
  uploadUrl,
} from "@/lib/uploads";
import { removeStoredFile, saveUploadStream, UploadError } from "../storage";

const log = logger.child({ route: "/api/admin/uploads/file.upload", method: "POST" });

export async function POST(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const purpose = parsePurpose(new URL(request.url).searchParams.get("for"));
  if (!purpose) {
    return NextResponse.json(
      { error: "Say what the upload is for (?for=video, captions or file)." },
      { status: 400 },
    );
  }
  const rawName = request.headers.get("x-upload-name");
  if (rawName === null) {
    return NextResponse.json({ error: "The X-Upload-Name header is missing." }, { status: 400 });
  }
  let originalName: string;
  try {
    originalName = cleanOriginalName(decodeURIComponent(rawName));
  } catch {
    return NextResponse.json({ error: "The file name isn't valid." }, { status: 400 });
  }

  const lengthHeader = request.headers.get("content-length");
  const declaredLength = lengthHeader === null ? null : Number(lengthHeader);
  const limit = maxBytesFor(purpose);
  if (declaredLength !== null && Number.isFinite(declaredLength) && declaredLength > limit) {
    log.info("Upload refused", { userId: admin.id, purpose, status: 413, declaredLength, limit });
    return NextResponse.json(
      { error: `That file is too large: uploads here can be at most ${formatBytes(limit)}.` },
      { status: 413 },
    );
  }
  if (!request.body) {
    return NextResponse.json({ error: "The file is empty." }, { status: 400 });
  }

  let saved: Awaited<ReturnType<typeof saveUploadStream>>;
  try {
    saved = await saveUploadStream(request.body, {
      originalName,
      purpose,
      declaredLength: Number.isFinite(declaredLength) ? declaredLength : null,
    });
  } catch (error) {
    if (error instanceof UploadError) {
      log.info("Upload refused", {
        userId: admin.id,
        purpose,
        status: error.status,
        reason: error.message,
      });
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    log.error("Upload failed", { userId: admin.id, purpose, error });
    return NextResponse.json(
      { error: "The upload didn't finish. Check your connection and try again." },
      { status: 500 },
    );
  }

  try {
    const upload = await prisma.$transaction(async (tx) => {
      const actor = await findActor(tx, admin.id);
      if (!actor) return null;
      const record = await tx.upload.create({
        data: {
          storedName: saved.storedName,
          originalName,
          contentType: saved.type.contentType,
          sizeBytes: saved.sizeBytes,
          uploadedById: actor.id,
        },
      });
      await recordAudit(tx, {
        actor,
        action: AUDIT_ACTIONS.uploadCreate,
        summary: uploadSummary(record),
      });
      return record;
    });
    if (!upload) {
      await removeStoredFile(saved.storedName);
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    log.info("Upload stored", {
      userId: admin.id,
      uploadId: upload.id,
      storedName: upload.storedName,
      purpose,
      contentType: upload.contentType,
      sizeBytes: upload.sizeBytes,
    });
    return NextResponse.json(
      {
        id: upload.id,
        storedName: upload.storedName,
        originalName: upload.originalName,
        contentType: upload.contentType,
        sizeBytes: upload.sizeBytes,
        url: uploadUrl(upload.storedName),
      },
      { status: 201 },
    );
  } catch (error) {
    await removeStoredFile(saved.storedName).catch(() => {});
    log.error("Recording an upload failed", {
      userId: admin.id,
      storedName: saved.storedName,
      error,
    });
    return NextResponse.json({ error: "The upload couldn't be saved." }, { status: 500 });
  }
}
