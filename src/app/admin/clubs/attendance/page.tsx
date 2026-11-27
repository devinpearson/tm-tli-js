import Link from "next/link";
import { redirect } from "next/navigation";

import { AttendanceImport } from "@/components/admin/attendance-import";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { ATTENDANCE_MAX_CHARS, ATTENDANCE_MAX_ROWS } from "@/lib/training-credits";
import { defaultReportRound, getTimeZone, listRounds, roundStatus } from "@/lib/training-rounds";

/** Crediting officers trained in person from an event's attendance list. */
export default async function AttendancePage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const rounds = await listRounds();
  const timeZone = getTimeZone();
  const now = new Date();
  const defaultRound = defaultReportRound(rounds, now, timeZone);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/admin/clubs" className="text-primary">
            ← Clubs
          </Link>
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Credit training in person</h2>
        <p className="mt-1 text-muted-foreground">
          Officers trained at a TLI event don't need to redo the videos. Upload the event's
          attendance list to credit them for a round: each person counts as trained for the club and
          officer role on their TLI profile, exactly like finishing an officer-training course, and
          is no longer reminded. You'll see who matches before anything is saved, and the import is
          recorded in the audit log.
        </p>
      </div>
      {rounds.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No training rounds yet. <Link href="/admin/rounds">Add a training round</Link> first.
        </p>
      ) : (
        <AttendanceImport
          rounds={rounds.map((round) => ({
            id: round.id,
            label:
              roundStatus(round, now, timeZone) === "current"
                ? `${round.name} (current)`
                : round.name,
          }))}
          defaultRoundId={defaultRound?.id ?? rounds[0].id}
          maxChars={ATTENDANCE_MAX_CHARS}
          maxRows={ATTENDANCE_MAX_ROWS}
        />
      )}
    </div>
  );
}
