import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { DataRequests } from "@/components/admin/data-requests";
import { LeaderAccess } from "@/components/admin/leader-access";
import { MergeAccounts } from "@/components/admin/merge-accounts";
import { TrainingCredits } from "@/components/admin/training-credits";
import { UserProfileEditor } from "@/components/admin/user-profile-editor";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { areaLabel } from "@/lib/club-sections";
import { formatStatus } from "@/lib/courses";
import { loadLeaderScopes, scopeLabelWithDistrict, suggestedScope } from "@/lib/leader-scopes";
import { formatOfficerRoles } from "@/lib/officer-roles";
import { prisma } from "@/lib/prisma";
import { listUserCredits } from "@/lib/training-credits";
import {
  CLUB_OFFICER_ROLES,
  clubOfficerRoles,
  defaultReportRound,
  formatRoundDate,
  getTimeZone,
  listRounds,
  roundStatus,
} from "@/lib/training-rounds";
import { clubLabel, loadTrainingHistory } from "@/lib/user-admin";

function formatDay(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(date);
}

/**
 * One person, for admins: their profile at a glance, their training history, correcting their
 * club and officer role, training credits, leader access, merging a duplicate account in, and a
 * member's data requests (download, deletion).
 */
export default async function AdminUserPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requireAdmin(await auth());
  if (!admin) redirect("/dashboard");

  const { id } = await params;
  // "Review merge" from the users list's checks (backlog 7.8) picks the duplicate already.
  const mergeWithParam = (await searchParams).mergeWith;
  const mergeWithId = Array.isArray(mergeWithParam) ? mergeWithParam[0] : mergeWithParam;
  const mergeWith =
    mergeWithId && mergeWithId !== id
      ? await prisma.user.findUnique({
          where: { id: mergeWithId },
          select: {
            id: true,
            name: true,
            email: true,
            memberNumber: true,
            clubNumber: true,
            role: true,
          },
        })
      : null;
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
      additionalOfficerRoles: true,
      role: true,
    },
  });
  if (!user) notFound();
  const [scopes, credits, rounds, history] = await Promise.all([
    loadLeaderScopes(user.id),
    listUserCredits(user.id),
    listRounds(),
    loadTrainingHistory(user.id),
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
        // "Area C02", as every other page writes it (backlog 8.8).
        areaLabel(user),
      ]
        .filter(Boolean)
        .join(" · ") || "Not given",
    ],
    ["Officer role", formatOfficerRoles(user) || "Not given"],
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
      <Card>
        <CardHeader>
          <CardTitle>
            <h3>Training history</h3>
          </CardTitle>
          <CardDescription>
            Courses started, completions with their certificates, and best quiz scores. Training
            done in person is under Training credits.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <section aria-labelledby="history-courses" className="space-y-2">
            <h4 id="history-courses" className="text-sm font-medium">
              Courses
            </h4>
            {history.courses.length === 0 ? (
              <p className="text-sm text-muted-foreground">{user.name} hasn't started a course.</p>
            ) : (
              <ul className="space-y-2">
                {history.courses.map((course) => (
                  <li
                    key={course.id}
                    className="flex flex-col gap-1 rounded-lg border p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="font-medium break-words">{course.courseTitle}</span>
                    <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
                      <Badge variant={course.status === "COMPLETED" ? "default" : "secondary"}>
                        {formatStatus(course.status)}
                      </Badge>
                      {course.status === "COMPLETED" ? null : <span>{course.percent}%</span>}
                      <span>
                        {course.completedAt
                          ? `completed ${formatDay(course.completedAt, timeZone)}`
                          : `last active ${formatDay(course.updatedAt, timeZone)}`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="history-completions" className="space-y-2">
            <h4 id="history-completions" className="text-sm font-medium">
              Completions
            </h4>
            {history.completions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No completions yet.</p>
            ) : (
              <ul className="space-y-2">
                {history.completions.map((completion) => (
                  <li key={completion.id} className="space-y-1 rounded-lg border p-3 text-sm">
                    <p className="font-medium break-words">{completion.courseTitle}</p>
                    <p className="text-muted-foreground">
                      {formatDay(completion.completedAt, timeZone)} ·{" "}
                      {completion.roundName ?? "No training round"} · certificate{" "}
                      <Link
                        href={`/verify/${completion.certificateCode}`}
                        className="font-mono text-primary underline-offset-4 hover:underline"
                      >
                        {completion.certificateCode}
                      </Link>
                    </p>
                    <p className="text-xs text-muted-foreground break-words">
                      Earned as {formatOfficerRoles(completion) || "no role"} of{" "}
                      {clubLabel(completion) ?? "no club"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {history.quizzes.length > 0 ? (
            <section aria-labelledby="history-quizzes" className="space-y-2">
              <h4 id="history-quizzes" className="text-sm font-medium">
                Best quiz scores
              </h4>
              <ul className="space-y-2">
                {history.quizzes.map((quiz) => (
                  <li
                    key={quiz.lessonId}
                    className="flex flex-col gap-1 rounded-lg border p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="break-words">
                      <span className="font-medium">{quiz.lessonTitle}</span>
                      {quiz.courseTitle ? (
                        <span className="text-muted-foreground"> · {quiz.courseTitle}</span>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground">
                      {quiz.bestScore}% best (
                      {quiz.bestScore >= quiz.passPercent
                        ? "passed"
                        : `pass mark ${quiz.passPercent}%`}
                      ) · {quiz.attempts} attempt{quiz.attempts === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </CardContent>
      </Card>
      <UserProfileEditor
        userId={user.id}
        userName={user.name}
        profile={{
          clubNumber: user.clubNumber,
          clubName: user.clubName,
          district: user.district,
          division: user.division,
          area: user.area,
          officerRole: user.officerRole,
          additionalOfficerRoles: user.additionalOfficerRoles,
        }}
      />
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
          // A credit names one role; someone holding two can be credited for the first here.
          officerRole: clubOfficerRoles(user)[0] ?? "",
        }}
      />
      <LeaderAccess
        userId={user.id}
        userName={user.name}
        scopes={scopes.map((scope) => ({ id: scope.id, label: scopeLabelWithDistrict(scope) }))}
        suggestion={suggestedScope(user)}
      />
      <div id="merge" className="scroll-mt-20">
        <MergeAccounts userId={user.id} userName={user.name} initialDuplicate={mergeWith} />
      </div>
      <DataRequests
        userId={user.id}
        userName={user.name}
        email={user.email}
        completions={history.completions.length}
        isSelf={user.id === admin.id}
      />
    </div>
  );
}
