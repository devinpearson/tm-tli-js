/**
 * Officers coming back for a new training round (backlog 8.1). Officer training counts per round,
 * so someone trained last round has to start the course again for it to count this round; the
 * course page offered that, but the dashboard suggested courses for other roles and called the
 * course simply "Completed". These rules decide what the dashboard, the course list and My club
 * say instead, and when to ask an officer whether their role changed at the elections.
 *
 * Pure apart from the loaders at the bottom.
 */

import {
  canRetake,
  currentRound,
  DEFAULT_TIME_ZONE,
  type RoundDates,
  roundForCompletion,
} from "@/lib/training-rounds";

type NamedRound = RoundDates & { name: string };

export type RetakeOffer = {
  courseId: string;
  /** The round open now, which the course would count for. */
  roundName: string;
  /** The round the latest completion counted for, if it fell in one. */
  earlierRoundName: string | null;
};

/**
 * The completed officer-training courses the learner may start again for the round open now:
 * completed, published, and not already completed during this round (canRetake).
 */
export function retakeOffers(input: {
  courses: { id: string; officerTraining: boolean; published: boolean }[];
  /** Courses whose progress is completed (CourseProgress.completedAt is set). */
  completed: ReadonlySet<string>;
  completions: { courseId: string | null; completedAt: Date }[];
  rounds: NamedRound[];
  now?: Date;
  timeZone?: string;
}): Map<string, RetakeOffer> {
  const timeZone = input.timeZone ?? DEFAULT_TIME_ZONE;
  const round = currentRound(input.rounds, input.now ?? new Date(), timeZone);
  const offers = new Map<string, RetakeOffer>();
  if (!round) return offers;
  for (const course of input.courses) {
    const dates = input.completions
      .filter((completion) => completion.courseId === course.id)
      .map((completion) => completion.completedAt)
      .sort((a, b) => b.getTime() - a.getTime());
    const eligible = canRetake({
      officerTraining: course.published && course.officerTraining,
      completed: input.completed.has(course.id),
      completionDates: dates,
      round,
      timeZone,
    });
    if (!eligible) continue;
    const latest = dates[0];
    offers.set(course.id, {
      courseId: course.id,
      roundName: round.name,
      earlierRoundName: latest
        ? (roundForCompletion(input.rounds, latest, timeZone)?.name ?? null)
        : null,
    });
  }
  return offers;
}

/** "Completed in Round 1 (Jun–Aug 2026). Start again so it counts for Round 2." */
export function retakeOfferText(offer: Pick<RetakeOffer, "roundName" | "earlierRoundName">) {
  const done = offer.earlierRoundName ? `Completed in ${offer.earlierRoundName}` : "Completed";
  return `${done}. Start again so it counts for ${offer.roundName}.`;
}

/**
 * The courses "Start here" may suggest, in order: what they've started, then courses for their
 * role (and officer training), then courses for everyone. Never a course aimed at other roles
 * they haven't started: an Area Director's course isn't a VP Education's next step.
 */
export function startHereCandidates<
  T extends { course: { targetRoles: readonly string[] }; state: { status: string } },
>(recommended: T[], others: T[]): T[] {
  const started = [...recommended, ...others].filter((item) => item.state.status === "IN_PROGRESS");
  const forEveryone = others.filter((item) => item.course.targetRoles.length === 0);
  return [...started, ...recommended, ...forEveryone];
}

/** Ask officers to confirm their role once a round has been open this long, at the most. */
export const ROLE_CHECK_WINDOW_DAYS = 45;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether to ask "Still Club Secretary?": they have an officer role, a round is open and began
 * within ROLE_CHECK_WINDOW_DAYS, they registered before it began, and they haven't confirmed or
 * changed their role since it began.
 */
export function needsRoleCheck(input: {
  hasOfficerRole: boolean;
  roleConfirmedAt: Date | null;
  createdAt: Date;
  round: Pick<RoundDates, "startsOn"> | null;
  now?: Date;
}): boolean {
  const { round } = input;
  if (!input.hasOfficerRole || !round) return false;
  const now = input.now ?? new Date();
  const started = round.startsOn.getTime();
  if (now.getTime() - started > ROLE_CHECK_WINDOW_DAYS * DAY_MS) return false;
  if (input.createdAt.getTime() >= started) return false;
  return !input.roleConfirmedAt || input.roleConfirmedAt.getTime() < started;
}

// --- Loading ---------------------------------------------------------------------------------

/** The learner's retake offers for the round open now, by course. */
export async function loadRetakeOffers(userId: string, now: Date = new Date()) {
  const { prisma } = await import("@/lib/prisma");
  const { getTimeZone } = await import("@/lib/training-rounds");
  const [progress, completions, rounds] = await Promise.all([
    prisma.courseProgress.findMany({
      where: { userId, completedAt: { not: null }, course: { officerTraining: true } },
      select: { courseId: true, course: { select: { officerTraining: true, published: true } } },
    }),
    prisma.courseCompletion.findMany({
      where: { userId, course: { officerTraining: true } },
      select: { courseId: true, completedAt: true },
    }),
    prisma.trainingRound.findMany(),
  ]);
  return retakeOffers({
    courses: progress.map((item) => ({ id: item.courseId, ...item.course })),
    completed: new Set(progress.map((item) => item.courseId)),
    completions,
    rounds,
    now,
    timeZone: getTimeZone(),
  });
}
