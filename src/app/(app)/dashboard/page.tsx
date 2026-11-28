import type { LessonProgress } from "@prisma/client";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CertificateLink } from "@/components/certificates/certificate-link";
import { MyClubCard } from "@/components/club/my-club-card";
import { OfficerTrainingTag } from "@/components/course/officer-training-tag";
import { RetakeButton, RetakeCard } from "@/components/course/retake-card";
import { RoleCheck } from "@/components/course/role-check";
import { RoundBanner } from "@/components/course/round-banner";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { auth } from "@/lib/auth";
import { formatCompletionDate } from "@/lib/completion-impact";
import {
  computeCoursePercent,
  courseNextStepText,
  formatStatus,
  getContinueTarget,
  getEstimatedDurationLabel,
} from "@/lib/courses";
import { leaderDashboardSummary, roundBannerAudience } from "@/lib/dashboard-summary";
import { leaderSummary, loadLeaderView } from "@/lib/leader-scopes";
import { loadMyClub } from "@/lib/my-club";
import { formatOfficerRoles } from "@/lib/officer-roles";
import { prisma } from "@/lib/prisma";
import { getLearnerCourses, type LearnerCourses } from "@/lib/queries";
import { forWhomLabel } from "@/lib/recommendations";
import {
  loadRetakeOffers,
  needsRoleCheck,
  type RetakeOffer,
  retakeOfferText,
  startHereCandidates,
} from "@/lib/returning-officer";
import { clubOfficerRoles, getCurrentRound, getTimeZone } from "@/lib/training-rounds";

type Item = LearnerCourses["others"][number];

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;

  const { officerRole, recommended, others, lessonProgressMap } = await getLearnerCourses(userId);

  let continueCard: {
    courseTitle: string;
    lessonTitle: string;
    moduleTitle: string;
    percent: number;
    href: string;
    /** Nothing done in this course yet: "Start here" rather than "Continue". */
    fresh: boolean;
  } | null = null;

  // Started courses first, then courses for their role, then courses for everyone; never one
  // aimed at another role they haven't started (backlog 8.1).
  const ordered = [...recommended, ...others];
  const retakes = await loadRetakeOffers(userId);
  const anyStarted = ordered.some((item) => item.state.status === "IN_PROGRESS");
  // With nothing started, officer training to count again for this round comes first.
  const firstRetake = anyStarted
    ? null
    : (ordered.find((item) => retakes.has(item.course.id)) ?? null);
  for (const { course, progress, state } of firstRetake
    ? []
    : startHereCandidates(recommended, others)) {
    if (state.completed) continue;

    const lesson = getContinueTarget(course, progress, lessonProgressMap);
    if (!lesson) continue;

    const moduleTitle =
      course.modules.find((module) => module.lessons.some((item) => item.id === lesson.id))
        ?.title ?? "Course";

    continueCard = {
      courseTitle: course.title,
      lessonTitle: lesson.title,
      moduleTitle,
      percent: computeCoursePercent(course, lessonProgressMap),
      href: `/courses/${course.slug}/lessons/${lesson.id}`,
      fresh:
        state.status === "NOT_STARTED" && computeCoursePercent(course, lessonProgressMap) === 0,
    };
    break;
  }

  const noCourses = recommended.length === 0 && others.length === 0;
  // First visit: nothing started anywhere yet, so "welcome back" would be wrong.
  const returning =
    lessonProgressMap.size > 0 || ordered.some((item) => item.state.status !== "NOT_STARTED");
  const firstName = session.user.name?.split(" ")[0];
  const round = await getCurrentRound();
  // Club officers see how their club is doing this round (names and statuses are on /club).
  const [myClub, profile, leaderView] = await Promise.all([
    round ? loadMyClub(userId, { round }) : null,
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        officerRole: true,
        additionalOfficerRoles: true,
        createdAt: true,
        roleConfirmedAt: true,
      },
    }),
    // Area and Division Directors get a short summary of their clubs (backlog 7.7).
    round ? loadLeaderView(userId, { roundId: round.id }) : null,
  ]);
  const leaderCard =
    leaderView?.round && leaderView.rows
      ? leaderDashboardSummary(leaderView.scopes, leaderSummary(leaderView.rows))
      : null;
  // "Still Club Secretary?" early in a round, until they confirm or change it (backlog 8.1).
  const roleCheck =
    profile &&
    needsRoleCheck({
      hasOfficerRole: Boolean(formatOfficerRoles(profile)),
      roleConfirmedAt: profile.roleConfirmedAt,
      createdAt: profile.createdAt,
      round,
    })
      ? formatOfficerRoles(profile)
      : null;
  const bannerAudience = roundBannerAudience({
    clubOfficer: clubOfficerRoles(profile).length > 0,
    leader: Boolean(leaderView),
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">
          {returning ? "Welcome back" : "Welcome"}
          {firstName ? `, ${firstName}` : ""}
        </h2>
        <p className="mt-1 text-muted-foreground">
          {returning
            ? "Continue your Toastmasters leadership training."
            : "Your Toastmasters leadership training starts here. Each course takes a few minutes at a time, and your progress is saved as you go."}
        </p>
      </div>

      {round ? (
        <RoundBanner round={round} timeZone={getTimeZone()} audience={bannerAudience} />
      ) : null}

      {roleCheck ? <RoleCheck roles={roleCheck} /> : null}

      {leaderCard ? (
        <Card>
          <CardHeader>
            <CardDescription>{leaderCard.title}</CardDescription>
            <CardTitle>
              <h3>{leaderCard.headline}</h3>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">{leaderCard.detail}</p>
            <ButtonLink href="/leader" variant="outline" className="w-full md:w-auto">
              Open {leaderCard.linkLabel}
            </ButtonLink>
          </CardContent>
        </Card>
      ) : null}

      {myClub?.state === "ok" ? <MyClubCard view={myClub.view} /> : null}

      {firstRetake ? (
        <RetakeCard
          courseId={firstRetake.course.id}
          courseTitle={firstRetake.course.title}
          roundName={retakes.get(firstRetake.course.id)?.roundName ?? ""}
          earlierRoundName={retakes.get(firstRetake.course.id)?.earlierRoundName}
        />
      ) : null}

      {continueCard ? (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader>
            <CardTitle>
              {continueCard.fresh ? "Start here" : "Continue where you left off"}
            </CardTitle>
            <CardDescription>
              {continueCard.courseTitle} · {continueCard.moduleTitle}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="font-medium">{continueCard.lessonTitle}</p>
              <div className="mt-3 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Course progress</span>
                  <span>{continueCard.percent}%</span>
                </div>
                <Progress value={continueCard.percent} aria-label="Course progress" />
              </div>
            </div>
            <ButtonLink href={continueCard.href} className="w-full">
              {continueCard.fresh ? "Start" : "Continue"}
            </ButtonLink>
          </CardContent>
        </Card>
      ) : null}

      {!officerRole && !noCourses ? (
        <p className="rounded-lg border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          Your officer role isn't set, so we can't recommend courses for it.{" "}
          <Link href="/profile" className="font-medium text-primary underline underline-offset-4">
            Add your role on your profile
          </Link>
          .
        </p>
      ) : null}

      {recommended.length > 0 ? (
        <section className="space-y-3" aria-labelledby="recommended-heading">
          <div>
            <h3 id="recommended-heading" className="text-lg font-semibold">
              Recommended for your role
            </h3>
            <p className="text-sm text-muted-foreground">
              Courses for {officerRole}, and officer training for every club officer.
            </p>
          </div>
          {recommended.map((item) => (
            <CourseCard
              key={item.course.id}
              item={item}
              userId={userId}
              lessonProgressMap={lessonProgressMap}
              retake={retakes.get(item.course.id) ?? null}
            />
          ))}
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="courses-heading">
        <h3 id="courses-heading" className="text-lg font-semibold">
          {recommended.length > 0 ? "Other courses" : "Your courses"}
        </h3>
        {noCourses ? (
          <Card>
            <CardContent className="py-8 text-sm text-muted-foreground">
              No published courses yet. Check back soon.
            </CardContent>
          </Card>
        ) : others.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Every course is recommended for your role.
          </p>
        ) : (
          others.map((item) => (
            <CourseCard
              key={item.course.id}
              item={item}
              userId={userId}
              lessonProgressMap={lessonProgressMap}
              retake={retakes.get(item.course.id) ?? null}
            />
          ))
        )}
      </section>
    </div>
  );
}

function CourseCard({
  item,
  userId,
  lessonProgressMap,
  retake,
}: {
  item: Item;
  userId: string;
  lessonProgressMap: Map<string, LessonProgress>;
  /** Completed in an earlier round: it can be started again to count for this one. */
  retake: RetakeOffer | null;
}) {
  const { course, state, progress } = item;
  // One line on what's next: the completion date, where to start, or the next requirement.
  const nextStep = retake
    ? retakeOfferText(retake)
    : state.completedAt
      ? `Completed on ${formatCompletionDate(state.completedAt)}`
      : courseNextStepText(course, lessonProgressMap, progress);
  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg">{course.title}</CardTitle>
            <CardDescription>
              {getEstimatedDurationLabel(course)} estimated · {forWhomLabel(course.targetRoles)}
              <OfficerTrainingTag officerTraining={course.officerTraining} />
            </CardDescription>
          </div>
          <Badge variant={state.completed ? "default" : "secondary"}>
            {formatStatus(state.status)}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Progress</span>
            <span>{state.percent}%</span>
          </div>
          <Progress value={state.percent} aria-label={`${course.title} progress`} />
        </div>
        {nextStep ? <p className="text-sm">{nextStep}</p> : null}
        {retake ? <RetakeButton courseId={course.id} className="w-full md:w-full" /> : null}
        <ButtonLink href={`/courses/${course.slug}`} variant="outline" className="w-full">
          Open course
        </ButtonLink>
        {state.completed ? (
          <CertificateLink courseId={course.id} userId={userId} className="w-full" />
        ) : null}
      </CardContent>
    </Card>
  );
}
