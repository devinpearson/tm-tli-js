/**
 * Courses aimed at officer roles (Course.targetRoles, values from OFFICER_ROLES). Every published
 * course stays open to everyone, since district leaders train across roles: targeting only decides
 * which courses a learner sees first, "Recommended for your role", and who a course's completion
 * figures are measured against. No Prisma here, so it's unit-tested without a database.
 */

import { OFFICER_ROLES } from "@/lib/constants";

export type OfficerRole = (typeof OFFICER_ROLES)[number];

const ROLE_ORDER = new Map<string, number>(OFFICER_ROLES.map((role, index) => [role, index]));

export function isOfficerRole(value: unknown): value is OfficerRole {
  return typeof value === "string" && ROLE_ORDER.has(value);
}

/**
 * Target roles as stored: known roles only, each once, in OFFICER_ROLES order. Returns null when
 * any value isn't an officer role, so the API can refuse it instead of silently dropping it.
 */
export function normalizeTargetRoles(values: readonly unknown[]): OfficerRole[] | null {
  if (!values.every(isOfficerRole)) return null;
  return [...new Set(values)].sort((a, b) => (ROLE_ORDER.get(a) ?? 0) - (ROLE_ORDER.get(b) ?? 0));
}

/** Who a course is for, as learners and admins read it: "Everyone" or the roles in order. */
export function formatTargetRoles(targetRoles: readonly string[]): string {
  if (targetRoles.length === 0) return "Everyone";
  return [...targetRoles]
    .sort((a, b) => (ROLE_ORDER.get(a) ?? 99) - (ROLE_ORDER.get(b) ?? 99))
    .join(", ");
}

/** The line on a course card: "For everyone" or "For Club Treasurer, Club President". */
export function forWhomLabel(targetRoles: readonly string[]): string {
  return targetRoles.length === 0 ? "For everyone" : `For ${formatTargetRoles(targetRoles)}`;
}

/** The seven club officer roles (the first seven of OFFICER_ROLES, as in training-rounds.ts). */
const CLUB_ROLES = new Set<string>(OFFICER_ROLES.slice(0, 7));

/**
 * True when the course is for the learner: it names their role, or it's officer training meant
 * for every club officer (no target roles) and they hold a club officer role. Other courses for
 * everyone stay under "Other courses".
 */
export function isRecommendedFor(
  targetRoles: readonly string[],
  officerRole: string | null,
  officerTraining = false,
) {
  if (!officerRole) return false;
  if (targetRoles.includes(officerRole)) return true;
  return targetRoles.length === 0 && officerTraining && CLUB_ROLES.has(officerRole);
}

/**
 * Splits a course list into the courses aimed at the learner's role and the rest, keeping the
 * order within each group. With no role set, everything is in `others`.
 */
export function groupByRole<T>(
  items: readonly T[],
  officerRole: string | null,
  targetRolesOf: (item: T) => readonly string[],
  officerTrainingOf: (item: T) => boolean = () => false,
): { recommended: T[]; others: T[] } {
  const recommended: T[] = [];
  const others: T[] = [];
  for (const item of items) {
    const forThem = isRecommendedFor(targetRolesOf(item), officerRole, officerTrainingOf(item));
    (forThem ? recommended : others).push(item);
  }
  return { recommended, others };
}

// --- Completion against the targeted audience ----------------------------------------------

/** Learners per current officer role; `null` is learners with no role set. */
export type CountsByRole = ReadonlyMap<string | null, number>;

export type AudienceCompletion = {
  /** Learners whose current role is one the course targets (everyone, for an untargeted course). */
  audience: number;
  /** Of those, how many have completed the course (CourseProgress.completedAt is set). */
  completed: number;
};

function sumRoles(counts: CountsByRole, targetRoles: readonly string[]): number {
  if (targetRoles.length === 0) {
    let total = 0;
    for (const count of counts.values()) total += count;
    return total;
  }
  return targetRoles.reduce((sum, role) => sum + (counts.get(role) ?? 0), 0);
}

/**
 * "X of Y learners in its target roles have completed it", from two small aggregates: learners
 * per role, and the course's completions per learner role. Learners are counted by the role they
 * have now, so someone who completed it as Treasurer and is now President counts as President.
 */
export function audienceCompletion(
  targetRoles: readonly string[],
  learnersByRole: CountsByRole,
  completedByRole: CountsByRole,
): AudienceCompletion {
  return {
    audience: sumRoles(learnersByRole, targetRoles),
    completed: sumRoles(completedByRole, targetRoles),
  };
}

export function formatAudienceCompletion(
  targetRoles: readonly string[],
  { audience, completed }: AudienceCompletion,
): string {
  const who = targetRoles.length === 0 ? "learners" : "learners in its target roles";
  if (audience === 0) {
    return targetRoles.length === 0
      ? "No learners yet."
      : "No learners have these roles on their profile yet.";
  }
  return `${completed} of ${audience} ${who} ${completed === 1 ? "has" : "have"} completed it.`;
}
