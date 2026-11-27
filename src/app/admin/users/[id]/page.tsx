import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { LeaderAccess } from "@/components/admin/leader-access";
import { TrainingCredits } from "@/components/admin/training-credits";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { loadLeaderScopes, scopeLabelWithDistrict, suggestedScope } from "@/lib/leader-scopes";
import { prisma } from "@/lib/prisma";
import { listUserCredits } from "@/lib/training-credits";
import {
  CLUB_OFFICER_ROLES,
  clubOfficerRole,
  defaultReportRound,
  formatRoundDate,
  getTimeZone,
  listRounds,
  roundStatus,
} from "@/lib/training-rounds";

function formatDay(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);
}

/** One person, for admins: their profile at a glance, training credits and leader access. */
export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const { id } = await params;
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      memberNumber: true,
      clubNumber: true,
      clubName: true,
      district: true,
      division: true,
      area: true,
      officerRole: true,
      role: true,
    },
  });
  if (!user) notFound();
  const [scopes, credits, rounds] = await Promise.all([
    loadLeaderScopes(user.id),
    listUserCredits(user.id),
    listRounds(),
  ]);
  const timeZone = getTimeZone();
  const now = new Date();
  const defaultRound = defaultReportRound(rounds, now, timeZone);
  const creditItems = credits.map((credit) => ({
    id: credit.id,
    roundName: credit.round.name,
    officerRole: credit.officerRole,
    club: credit.clubName
      ? `${credit.clubName} (#${credit.clubNumber})`
      : `club #${credit.clubNumber}`,
    reason: credit.reason,
    details: [
      `Added by ${credit.createdByName} on ${formatDay(credit.createdAt, timeZone)}`,
      credit.source === "ATTENDANCE_LIST" ? "from an attendance list" : null,
      credit.trainedOn ? `trained ${formatRoundDate(credit.trainedOn)}` : null,
    ]
      .filter(Boolean)
      .join(" · "),
  }));

  const details: [string, string][] = [
    ["Email", user.email],
    ["Member number", user.memberNumber],
    [
      "Club",
      user.clubNumber
        ? `${user.clubName ?? "Club"} (#${user.clubNumber})`
        : "No club on their profile",
    ],
    [
      "Place",
      [
        user.district && `District ${user.district}`,
        user.division && `Division ${user.division}`,
        user.area && `Area ${user.area}`,
      ]
        .filter(Boolean)
        .join(" · ") || "Not given",
    ],
    ["Officer role", user.officerRole ?? "Not given"],
    ["Access", user.role === "ADMIN" ? "Admin" : "Learner"],
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm">
          <Link href="/admin/users" className="text-primary">
            ← Users
          </Link>
        </p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">{user.name}</h2>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h3>Profile</h3>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            {details.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <TrainingCredits
        userId={user.id}
        userName={user.name}
        credits={creditItems}
        rounds={rounds.map((round) => ({
          id: round.id,
          label:
            roundStatus(round, now, timeZone) === "current"
              ? `${round.name} (current)`
              : round.name,
        }))}
        defaultRoundId={defaultRound?.id ?? ""}
        roles={CLUB_OFFICER_ROLES}
        defaults={{
          clubNumber: user.clubNumber ?? "",
          officerRole: clubOfficerRole(user.officerRole) ?? "",
        }}
      />
      <LeaderAccess
        userId={user.id}
        userName={user.name}
        scopes={scopes.map((scope) => ({ id: scope.id, label: scopeLabelWithDistrict(scope) }))}
        suggestion={suggestedScope(user)}
      />
    </div>
  );
}
