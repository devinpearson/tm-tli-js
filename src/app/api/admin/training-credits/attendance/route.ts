import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { AUDIT_ACTIONS, findActor, personLabel, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { canonicalClubNumber } from "@/lib/clubs";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  type AttendancePreview,
  attendanceInputSchema,
  attendanceSummary,
  parseAttendance,
  previewAttendance,
  validateReason,
  validateTrainedOn,
} from "@/lib/training-credits";

const log = logger.child({ route: "/api/admin/training-credits/attendance", method: "POST" });

/** What the page shows for a preview: who, where and why, without emails of matched people. */
function previewBody(preview: AttendancePreview) {
  const person = (user: AttendancePreview["toCredit"][number]["user"]) => ({
    userId: user.id,
    name: user.name,
    memberNumber: user.memberNumber,
    clubNumber: user.clubNumber,
    clubName: user.clubName,
    officerRole: user.officerRole,
  });
  return {
    toCredit: preview.toCredit.map((item) => ({
      line: item.line,
      ...person(item.user),
      role: item.role,
    })),
    alreadyCredited: preview.alreadyCredited.map((item) => ({
      line: item.line,
      ...person(item.user),
    })),
    notCreditable: preview.notCreditable.map((item) => ({
      line: item.line,
      ...person(item.user),
      problem: item.problem,
    })),
    unmatched: preview.unmatched,
    invalid: preview.invalid,
    duplicates: preview.duplicates,
  };
}

/**
 * POST /api/admin/training-credits/attendance: an attendance list (CSV text of member numbers
 * and/or emails) for a round, with a reason. Without `confirm` it answers a preview: who would be
 * credited, who already is, who can't be (no club or club officer role on their profile) and who
 * isn't registered on TLI. With `confirm: true` it matches again and credits everyone in
 * "toCredit" in one transaction, with one audit entry summarising the import.
 */
export async function POST(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = attendanceInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Choose a round, a reason and a list." },
      { status: 400 },
    );
  }
  const input = parsed.data;
  const round = await prisma.trainingRound.findUnique({ where: { id: input.roundId } });
  if (!round) return NextResponse.json({ error: "That round no longer exists." }, { status: 404 });
  const reason = validateReason(input.reason);
  if (!reason.ok) return NextResponse.json({ error: reason.error }, { status: 400 });
  const trainedOn = validateTrainedOn(input.trainedOn, round);
  if (!trainedOn.ok) return NextResponse.json({ error: trainedOn.error }, { status: 400 });
  const attendance = parseAttendance(input.text);
  if ("ok" in attendance) return NextResponse.json({ error: attendance.error }, { status: 400 });

  if (!input.confirm) {
    const preview = await previewAttendance(attendance, round.id);
    return NextResponse.json({
      round: { id: round.id, name: round.name },
      ...previewBody(preview),
    });
  }

  const result = await prisma.$transaction(
    async (tx) => {
      const actor = await findActor(tx, admin.id);
      if (!actor) return null;
      const preview = await previewAttendance(attendance, round.id, tx);
      const { count } = await tx.trainingCredit.createMany({
        data: preview.toCredit.map(({ user, role }) => ({
          userId: user.id,
          roundId: round.id,
          reason: reason.reason,
          source: "ATTENDANCE_LIST" as const,
          trainedOn: trainedOn.trainedOn,
          name: user.name,
          memberNumber: user.memberNumber,
          clubNumber: canonicalClubNumber(user.clubNumber) ?? "",
          clubName: user.clubName,
          district: user.district,
          division: user.division,
          area: user.area,
          officerRole: role,
          createdById: actor.id,
          createdByName: personLabel(actor),
        })),
        skipDuplicates: true,
      });
      if (count > 0) {
        await recordAudit(tx, {
          actor,
          action: AUDIT_ACTIONS.trainingCreditImport,
          summary: attendanceSummary({
            roundName: round.name,
            reason: reason.reason,
            credited: count,
            alreadyCredited: preview.alreadyCredited.length + (preview.toCredit.length - count),
            notCreditable: preview.notCreditable.length,
            unmatched: preview.unmatched.length,
          }),
        });
      }
      return { credited: count, preview };
    },
    { timeout: 20_000 },
  );
  if (!result) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  log.info("Attendance list imported", { roundId: round.id, credited: result.credited });
  return NextResponse.json({
    round: { id: round.id, name: round.name },
    credited: result.credited,
    ...previewBody(result.preview),
  });
}
