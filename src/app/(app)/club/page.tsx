import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ClubReminderActions } from "@/components/admin/club-reminder-actions";
import { CopyWhatsAppMessage } from "@/components/club/copy-whatsapp-message";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { getAppOrigin } from "@/lib/certificates";
import type { OfficerStatus } from "@/lib/club-status";
import { clubProgressLabel, loadMyClub, type MyClubPerson } from "@/lib/my-club";
import { OFFICERS_TRAINED_GOAL } from "@/lib/training-rounds";

export const metadata: Metadata = {
  title: "My club | TLI Training",
};

const BADGE_VARIANT: Record<OfficerStatus, "default" | "secondary" | "outline"> = {
  trained: "default",
  in_progress: "secondary",
  registered: "outline",
  not_registered: "outline",
};

/** "Pieter v.d. M. (you), trained in Round 1, not yet this round" (backlog 8.1). */
function peopleLabel(people: MyClubPerson[]): string {
  return people
    .map((person) => {
      const name = person.you ? `${person.name} (you)` : person.name;
      return person.trainedLastRound
        ? `${name}, trained in ${person.trainedLastRound}, not yet this round`
        : name;
    })
    .join("; ");
}

/**
 * A club officer's view of their own club's officer training this round: each of the seven roles
 * with who holds it (first name, last initial) and whether they're done. The club comes from the
 * officer's profile in the database on every request.
 */
export default async function MyClubPage() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/login");

  const result = await loadMyClub(userId, { origin: await getAppOrigin(), withReminders: true });

  if (result.state === "not_officer") {
    const needsClub = result.missing.includes("club");
    const needsRole = result.missing.includes("officer_role");
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-semibold tracking-tight">My club</h2>
        <Card>
          <CardHeader>
            <CardTitle>This page is for club officers</CardTitle>
            <CardDescription>
              {needsClub && needsRole
                ? "Add your club and your club officer role on your profile"
                : needsClub
                  ? "Add your club on your profile"
                  : "Add your club officer role (for example Club President) on your profile"}{" "}
              to see which of your club's seven officers have finished officer training this round.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/profile" className="text-sm font-medium text-primary">
              Go to your profile
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (result.state === "no_round") {
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-semibold tracking-tight">
          {result.clubName ?? `Club ${result.clubNumber}`}
        </h2>
        <p className="text-sm text-muted-foreground">
          No officer training round is open right now. Once the district opens one, you'll see which
          of your club's officers have finished it here.
        </p>
      </div>
    );
  }

  const { view } = result;
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight break-words">
          {view.clubName ?? `Club ${view.clubNumber}`}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Club {view.clubNumber} · {view.round.name}, {view.round.endsLabel}
        </p>
      </div>

      <Card className={view.meetsGoal ? "border-primary/30 bg-primary/5" : undefined}>
        <CardHeader>
          <CardDescription>Officers trained this round</CardDescription>
          <CardTitle className="text-2xl tabular-nums">
            {view.trainedCount} of {view.total}
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {view.needed > 0 ? (
            <p>
              <span className="font-medium">Needs {view.needed} more</span> to reach{" "}
              {OFFICERS_TRAINED_GOAL}, Distinguished Club Program goal 9.
            </p>
          ) : (
            <p>
              <span className="font-medium">Goal reached.</span> {OFFICERS_TRAINED_GOAL} or more
              officers are trained this round; every officer who finishes still helps the club.
            </p>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="officers-heading" className="space-y-3">
        <h3 id="officers-heading" className="text-lg font-semibold">
          Your club's officers
        </h3>
        <ul className="divide-y rounded-lg border">
          {view.roles.map((role) => (
            <li key={role.role} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="font-medium">{role.role}</p>
                <p className="text-sm break-words text-muted-foreground">
                  {role.people.length > 0
                    ? peopleLabel(role.people)
                    : role.status === "not_registered"
                      ? "Not on TLI yet"
                      : "—"}
                </p>
              </div>
              <Badge variant={BADGE_VARIANT[role.status]} className="mt-0.5">
                {role.label}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          {clubProgressLabel(view)}. Names come from members' own TLI profiles; an officer who isn't
          on TLI yet shows as "Nobody registered".
        </p>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>
            <h3>Nudge your club</h3>
          </CardTitle>
          <CardDescription>
            {result.reminders
              ? "Email the officers who haven't finished (you see who it goes to and the message first), or copy a message for your club's WhatsApp group. Your Area Director can send the same email; it goes at most once every few days, whoever sends it."
              : "A message for your club's WhatsApp group with who still has to finish, by first name only."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {result.reminders ? (
            <ClubReminderActions
              clubLabel={view.clubName ?? `club ${view.clubNumber}`}
              clubNumber={view.clubNumber}
              {...result.reminders}
            />
          ) : (
            <CopyWhatsAppMessage message={view.whatsAppMessage} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
