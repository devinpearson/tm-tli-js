import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { uploadDeleteSummary, uploadInUseMessage } from "@/lib/uploads";
import { findUploadUses, removeStoredFile } from "../storage";

const log = logger.child({ route: "/api/admin/uploads/[uploadId]", method: "DELETE" });

/**
 * DELETE /api/admin/uploads/:uploadId: removes an upload's file and record, audited. Refused
 * (409) while a lesson or module still links to it, so no learner is left with a broken video
 * or download.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ uploadId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { uploadId } = await params;
  const upload = await prisma.upload.findUnique({ where: { id: uploadId } });
  if (!upload) {
    return NextResponse.json({ error: "This upload no longer exists." }, { status: 404 });
  }

  const uses = (await findUploadUses()).get(upload.storedName) ?? [];
  if (uses.length > 0) {
    log.info("Upload delete refused: in use", { uploadId: upload.id, uses: uses.length });
    return NextResponse.json({ error: uploadInUseMessage(uses), uses }, { status: 409 });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const actor = await findActor(tx, admin.id);
      if (!actor) return { status: 403 as const, error: "Forbidden" };
      const deleted = await tx.upload.deleteMany({ where: { id: upload.id } });
      if (deleted.count === 0) {
        return { status: 404 as const, error: "This upload no longer exists." };
      }
      await recordAudit(tx, {
        actor,
        action: AUDIT_ACTIONS.uploadDelete,
        summary: uploadDeleteSummary(upload),
      });
      // Last, so a file that can't be removed rolls the record back and the admin can retry.
      await removeStoredFile(upload.storedName);
      return { status: 200 as const };
    });
    if (result.status !== 200) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    log.info("Upload deleted", {
      uploadId: upload.id,
      storedName: upload.storedName,
      userId: admin.id,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    log.error("Deleting an upload failed", { uploadId: upload.id, userId: admin.id, error });
    return NextResponse.json({ error: "The upload couldn't be deleted." }, { status: 500 });
  }
}
