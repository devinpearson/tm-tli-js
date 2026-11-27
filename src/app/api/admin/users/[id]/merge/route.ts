import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { mergeUsers, previewMerge, toMergePreview } from "@/lib/user-merge";

const log = logger.child({ route: "/api/admin/users/[id]/merge" });

/**
 * GET /api/admin/users/:id/merge?duplicateId=…: what merging that account into this one would
 * move, combine and drop (src/lib/user-merge.ts). Changes nothing.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const duplicateId = new URL(request.url).searchParams.get("duplicateId")?.trim();
  if (!duplicateId) {
    return NextResponse.json({ error: "Choose the duplicate account." }, { status: 400 });
  }
  const { id } = await params;
  const lookup = await previewMerge(id, duplicateId);
  if (!lookup.ok) return NextResponse.json({ error: lookup.error }, { status: lookup.status });
  return NextResponse.json(toMergePreview(lookup));
}

const mergeSchema = z.object({
  duplicateId: z.string().trim().min(1, "Choose the duplicate account."),
  /** The duplicate's email, typed. */
  confirm: z.string().max(320),
});

/**
 * POST /api/admin/users/:id/merge { duplicateId, confirm }: moves everything from the duplicate
 * account to this one in one transaction, deletes the duplicate and audits it. Refused for the
 * same account (400), an admin duplicate (409) and a wrong confirmation (400).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = mergeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Choose the duplicate account." },
      { status: 400 },
    );
  }

  const { id } = await params;
  const result = await mergeUsers({
    keepId: id,
    duplicateId: parsed.data.duplicateId,
    actorId: admin.id,
    confirm: parsed.data.confirm,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  log.info("Accounts merged", { method: "POST", keepId: id, adminId: admin.id });
  return NextResponse.json({ ...result.preview, summary: result.summary });
}
