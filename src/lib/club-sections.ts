/**
 * The Clubs report and the leader view, put in the order a leader acts on them (backlog 7.1):
 *
 * - "Act now": below the goal, and someone registered hasn't finished or the club is one or two
 *   short of OFFICERS_TRAINED_GOAL. Fewest needed first, then most people outstanding.
 * - "At the goal": OFFICERS_TRAINED_GOAL or more roles trained.
 * - "No officers on TLI yet": no registered officers and nothing trained; shown as one compact list
 *   with a registration link to share.
 * - "Other clubs": the rest (registered people, none outstanding, three or more short), and the
 *   "No club given" bucket last.
 *
 * Also the area label leaders use ("Area D01": every division has an Area 01) and the overview's
 * "Closest to the goal". Pure and unit-tested.
 */

import { type ClubStatusRow, outstandingPeople } from "@/lib/club-status";
import { areaKey } from "@/lib/leader-scopes";
import {
  CLUB_OFFICER_ROLES,
  type ClubPlace,
  formatRoundDate,
  OFFICERS_TRAINED_GOAL,
} from "@/lib/training-rounds";

/** Clubs this many roles short of the goal or closer are in "Act now" even with nobody outstanding. */
export const ACT_NOW_MAX_NEEDED = 2;

/** How many clubs the admin overview's "Closest to the goal" lists. */
export const CLOSEST_TO_GOAL_LIMIT = 5;

export type SectionRow = Pick<
  ClubStatusRow,
  | "clubNumber"
  | "clubName"
  | "division"
  | "area"
  | "roles"
  | "trainedCount"
  | "needed"
  | "meetsGoal"
>;

export type ClubSectionKey = "act_now" | "at_goal" | "nobody_yet" | "other";

/** "Area D01" (division and area), "Area 01" without a division, or null without an area. */
export function areaLabel(place: Pick<ClubPlace, "division" | "area">): string | null {
  if (!place.area?.trim()) return null;
  return `Area ${areaKey(place)}`;
}

/**
 * Toastmasters' club status, said so a leader understands it (backlog 8.8): "Low" alone meant
 * nothing to Ayesha. Null for an active club or an unknown status.
 */
export function clubStatusLabel(status: string | null | undefined): string | null {
  const value = status?.trim();
  if (!value || value.toLowerCase() === "active") return null;
  switch (value.toLowerCase()) {
    case "low":
      return "Low membership (under 8 members)";
    case "suspended":
      return "Suspended by Toastmasters";
    case "ineligible":
      return "Ineligible (dues not paid)";
    default:
      return `Toastmasters status: ${value}`;
  }
}

/** Nobody holding one of the club's roles is on TLI, and nothing is trained. */
export function nobodyOnTli(row: Pick<SectionRow, "roles" | "trainedCount">): boolean {
  return row.trainedCount === 0 && row.roles.every((role) => role.status === "not_registered");
}

/** Which section a club belongs in. The "No club given" bucket is always "other". */
export function clubSection(row: SectionRow): ClubSectionKey {
  if (!row.clubNumber) return "other";
  if (row.meetsGoal) return "at_goal";
  if (nobodyOnTli(row)) return "nobody_yet";
  if (outstandingPeople(row).length > 0 || row.needed <= ACT_NOW_MAX_NEEDED) return "act_now";
  return "other";
}

function nameOf(row: Pick<SectionRow, "clubName" | "clubNumber">): string {
  return (row.clubName ?? row.clubNumber ?? "").trim().toLowerCase();
}

function byName(a: SectionRow, b: SectionRow): number {
  return (
    nameOf(a).localeCompare(nameOf(b)) ||
    (a.clubNumber ?? "").localeCompare(b.clubNumber ?? "", undefined, { numeric: true })
  );
}

/** Fewest roles needed first, then most people outstanding, then by name. */
export function byClosestToGoal(a: SectionRow, b: SectionRow): number {
  return (
    a.needed - b.needed || outstandingPeople(b).length - outstandingPeople(a).length || byName(a, b)
  );
}

export type ClubSections<T> = {
  actNow: T[];
  atGoal: T[];
  nobodyYet: T[];
  other: T[];
};

/**
 * Splits clubs into the four sections, each in its own order: "Act now" and "Other clubs"
 * closest to the goal first (the no-club bucket last), "At the goal" and "No officers on TLI yet" by
 * area then name.
 */
export function sectionClubs<T>(items: T[], rowOf: (item: T) => SectionRow): ClubSections<T> {
  const sections: ClubSections<T> = { actNow: [], atGoal: [], nobodyYet: [], other: [] };
  const keyed: Record<ClubSectionKey, keyof ClubSections<T>> = {
    act_now: "actNow",
    at_goal: "atGoal",
    nobody_yet: "nobodyYet",
    other: "other",
  };
  for (const item of items) sections[keyed[clubSection(rowOf(item))]].push(item);

  const byArea = (a: T, b: T) =>
    areaKey(rowOf(a)).localeCompare(areaKey(rowOf(b)), undefined, { numeric: true }) ||
    byName(rowOf(a), rowOf(b));
  sections.actNow.sort((a, b) => byClosestToGoal(rowOf(a), rowOf(b)));
  sections.atGoal.sort(byArea);
  sections.nobodyYet.sort(byArea);
  sections.other.sort((a, b) => {
    const rowA = rowOf(a);
    const rowB = rowOf(b);
    if (!rowA.clubNumber !== !rowB.clubNumber) return rowA.clubNumber ? -1 : 1;
    return byClosestToGoal(rowA, rowB);
  });
  return sections;
}

/** Someone holding one of the club's roles is on TLI, or a role is trained. */
function someoneOnTli(row: Pick<SectionRow, "roles" | "trainedCount">): boolean {
  return !nobodyOnTli(row);
}

/**
 * The admin overview's quick wins: clubs below the goal, those with someone on TLI first, then
 * fewest needed and most people outstanding. The "No club given" bucket is left out.
 */
export function closestToGoalClubs<T extends SectionRow>(
  rows: T[],
  limit = CLOSEST_TO_GOAL_LIMIT,
): T[] {
  return rows
    .filter((row) => row.clubNumber && !row.meetsGoal)
    .sort((a, b) => Number(someoneOnTli(b)) - Number(someoneOnTli(a)) || byClosestToGoal(a, b))
    .slice(0, limit);
}

/** The registration page to share with clubs that have nobody on TLI. */
export function registrationUrl(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/register`;
}

/**
 * The message to share with clubs nobody has registered from yet (a WhatsApp group or an email
 * to the club's officers): the round, the goal and the registration link.
 */
export function registrationInviteMessage(input: {
  roundName: string;
  roundEndsOn: Date;
  origin: string;
}): string {
  return [
    `Hi club officers! Officer training for ${input.roundName} is open until ${formatRoundDate(input.roundEndsOn)}.`,
    `Distinguished Club Program goal 9 needs ${OFFICERS_TRAINED_GOAL} of your ${CLUB_OFFICER_ROLES.length} club officers trained, and the training is online.`,
    "",
    `Register with your member number, club and role: ${registrationUrl(input.origin)}`,
  ].join("\n");
}
