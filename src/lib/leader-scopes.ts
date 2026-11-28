/**
 * Area, Division and District leaders' scopes (LeaderScope): which clubs a leader may see on the
 * read-only leader view (/leader) and remind about officer training.
 *
 * A scope is assigned by an admin (/admin/users/[id]); it is the only thing that grants the
 * leader view. It is read from the database on every request, never from the session.
 *
 * - AREA: one area of one division of a district ("Area D01 Director").
 * - DIVISION: every area of one division ("Division D Director").
 * - DISTRICT: every club in the district ("District 74").
 *
 * Places are compared normalised (normalizePlace): trimmed, upper case, a district's leading
 * zeros dropped and a numeric area padded to two digits, the way the Toastmasters reports (and so
 * profiles and completion snapshots) write them: district "74", division "D", area "01".
 *
 * The rules are pure (and unit-tested); prisma is imported where it's used.
 */

import { z } from "zod";
import { type ClubStatusRow, loadClubStatus, sortByRisk } from "@/lib/club-status";
import { canonicalClubNumber } from "@/lib/clubs";
import { holdsRole } from "@/lib/officer-roles";
import { oldestAsOf } from "@/lib/official-count";
import {
  type ClubPlace,
  defaultReportRound,
  getTimeZone,
  listRounds,
  OFFICERS_TRAINED_GOAL,
  type RoundDates,
} from "@/lib/training-rounds";

export const LEADER_LEVELS = ["AREA", "DIVISION", "DISTRICT"] as const;
export type LeaderLevel = (typeof LEADER_LEVELS)[number];

export const LEADER_LEVEL_LABELS: Record<LeaderLevel, string> = {
  AREA: "Area Director",
  DIVISION: "Division Director",
  DISTRICT: "District leader",
};

export type LeaderScopeFields = {
  level: LeaderLevel;
  district: string;
  division: string | null;
  area: string | null;
};

export type LeaderScope = LeaderScopeFields & { id: string };

// --- Normalising and validating ---------------------------------------------------------------

const PLACE_PATTERN = /^[A-Z0-9]{1,10}$/;

type PlaceKind = "district" | "division" | "area";

/**
 * A district, division or area as it's compared and stored: trimmed and upper case; a district's
 * leading zeros dropped ("074" is "74"); a numeric area padded to two digits ("1" is "01").
 * Null for empty values.
 */
export function normalizePlace(kind: PlaceKind, value: string | null | undefined): string | null {
  const text = value?.trim().toUpperCase() ?? "";
  if (!text) return null;
  if (/^\d+$/.test(text)) {
    if (kind === "district") return text.replace(/^0+(?=\d)/, "");
    if (kind === "area") return text.replace(/^0+(?=\d)/, "").padStart(2, "0");
  }
  return text;
}

export const leaderScopeInputSchema = z.object({
  level: z.enum(LEADER_LEVELS, "Choose Area, Division or District."),
  district: z.string().max(20),
  division: z.string().max(20).nullish(),
  area: z.string().max(20).nullish(),
});

export type LeaderScopeInput = z.infer<typeof leaderScopeInputSchema>;

export type LeaderScopeValidation =
  | { ok: true; scope: LeaderScopeFields }
  | { ok: false; error: string };

/**
 * Checks a new scope and normalises it: AREA needs a division and an area, DIVISION a division,
 * DISTRICT only the district (anything finer is dropped). An area typed with its division in
 * front ("D01" for division D) is accepted as "01".
 */
export function validateLeaderScope(input: LeaderScopeInput): LeaderScopeValidation {
  const district = normalizePlace("district", input.district);
  if (!district || !PLACE_PATTERN.test(district)) {
    return { ok: false, error: "Enter the district, for example 74." };
  }
  if (input.level === "DISTRICT") {
    return { ok: true, scope: { level: "DISTRICT", district, division: null, area: null } };
  }

  const division = normalizePlace("division", input.division);
  if (!division || !PLACE_PATTERN.test(division)) {
    return { ok: false, error: "Enter the division, for example D." };
  }
  if (input.level === "DIVISION") {
    return { ok: true, scope: { level: "DIVISION", district, division, area: null } };
  }

  let areaText = input.area?.trim().toUpperCase() ?? "";
  if (areaText.length > division.length && areaText.startsWith(division)) {
    const rest = areaText.slice(division.length);
    if (/^\d+$/.test(rest)) areaText = rest;
  }
  const area = normalizePlace("area", areaText);
  if (!area || !PLACE_PATTERN.test(area)) {
    return { ok: false, error: "Enter the area, for example 01." };
  }
  return { ok: true, scope: { level: "AREA", district, division, area } };
}

/** The same scope (after normalising), so it isn't granted twice. */
export function sameScope(a: LeaderScopeFields, b: LeaderScopeFields): boolean {
  return (
    a.level === b.level &&
    normalizePlace("district", a.district) === normalizePlace("district", b.district) &&
    normalizePlace("division", a.division) === normalizePlace("division", b.division) &&
    normalizePlace("area", a.area) === normalizePlace("area", b.area)
  );
}

/**
 * What to offer on the admin form for a person: their own division and area from their profile,
 * as a Division Director's scope when that's their role, else an Area Director's when they have
 * an area, else the widest scope their profile allows.
 */
export function suggestedScope(profile: {
  district: string | null;
  division: string | null;
  area: string | null;
  officerRole: string | null;
  additionalOfficerRoles?: string[] | null;
}): { level: LeaderLevel; district: string; division: string; area: string } {
  const district = normalizePlace("district", profile.district) ?? "";
  const division = normalizePlace("division", profile.division) ?? "";
  const area = normalizePlace("area", profile.area) ?? "";
  let level: LeaderLevel = "AREA";
  if (holdsRole(profile, "Division Director") && division) level = "DIVISION";
  else if (division && area) level = "AREA";
  else if (division) level = "DIVISION";
  else if (district) level = "DISTRICT";
  return { level, district, division, area };
}

// --- Labels -----------------------------------------------------------------------------------

/** "Area D01", "Division D" or "District 74". */
export function scopePlaceLabel(scope: LeaderScopeFields): string {
  if (scope.level === "AREA") return `Area ${scope.division ?? ""}${scope.area ?? ""}`;
  if (scope.level === "DIVISION") return `Division ${scope.division ?? ""}`;
  return `District ${scope.district}`;
}

/** "Area D01 Director", "Division D Director" or "District 74". */
export function scopeLabel(scope: LeaderScopeFields): string {
  if (scope.level === "DISTRICT") return scopePlaceLabel(scope);
  return `${scopePlaceLabel(scope)} Director`;
}

/** "Area D01 Director, District 74": with the district, for admins who see every district. */
export function scopeLabelWithDistrict(scope: LeaderScopeFields): string {
  return scope.level === "DISTRICT"
    ? scopeLabel(scope)
    : `${scopeLabel(scope)}, District ${scope.district}`;
}

/**
 * The navigation item's text: "My area" or "My division" for a single scope of that level, else
 * "Leadership". `short` fits the phone's bottom bar.
 */
export function leaderNavLabel(scopes: Pick<LeaderScopeFields, "level">[]): {
  label: string;
  short: string;
} | null {
  if (scopes.length === 0) return null;
  const levels = new Set(scopes.map((scope) => scope.level));
  if (scopes.length === 1 && levels.has("AREA")) return { label: "My area", short: "My area" };
  if (scopes.length === 1 && levels.has("DIVISION")) {
    return { label: "My division", short: "Division" };
  }
  return { label: "Leadership", short: "Leader" };
}

// --- Matching clubs ---------------------------------------------------------------------------

/** The club is inside the scope (district, and division and area as the level needs). */
export function scopeIncludes(
  scope: LeaderScopeFields,
  place: { district: string | null; division?: string | null; area?: string | null },
): boolean {
  const district = normalizePlace("district", place.district);
  if (!district || district !== normalizePlace("district", scope.district)) return false;
  if (scope.level === "DISTRICT") return true;
  const division = normalizePlace("division", place.division);
  if (!division || division !== normalizePlace("division", scope.division)) return false;
  if (scope.level === "DIVISION") return true;
  const area = normalizePlace("area", place.area);
  return Boolean(area) && area === normalizePlace("area", scope.area);
}

export function inAnyScope(
  scopes: LeaderScopeFields[],
  place: { district: string | null; division?: string | null; area?: string | null },
): boolean {
  return scopes.some((scope) => scopeIncludes(scope, place));
}

const LEVEL_RANK: Record<LeaderLevel, number> = { DISTRICT: 0, DIVISION: 1, AREA: 2 };

/**
 * The scopes without duplicates or scopes inside another one (an area inside a division the
 * leader also has), widest first.
 */
export function distinctScopes<T extends LeaderScopeFields>(scopes: T[]): T[] {
  const sorted = [...scopes].sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
  const kept: T[] = [];
  for (const scope of sorted) {
    const covered = kept.some((wider) =>
      scopeIncludes(wider, {
        district: scope.district,
        division: scope.division,
        area: scope.area,
      }),
    );
    if (!covered) kept.push(scope);
  }
  return kept;
}

/**
 * The club filters to load for the scopes: one per district (the reports API lists a district's
 * clubs at once). Rows are then narrowed with inAnyScope.
 */
export function scopeDistricts(scopes: LeaderScopeFields[]): string[] {
  const districts = scopes
    .map((scope) => normalizePlace("district", scope.district))
    .filter((value): value is string => Boolean(value));
  return [...new Set(districts)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** Keeps the rows for real clubs inside any of the scopes. */
export function rowsInScopes<T extends ClubPlace & { clubNumber: string | null }>(
  rows: T[],
  scopes: LeaderScopeFields[],
): T[] {
  return rows.filter((row) => row.clubNumber && inAnyScope(scopes, row));
}

/** "D01": a division and area together, how leaders name an area. */
export function areaKey(place: Pick<ClubPlace, "division" | "area">): string {
  return `${normalizePlace("division", place.division) ?? ""}${normalizePlace("area", place.area) ?? ""}`;
}

export type AreaBreakdownRow = {
  key: string;
  division: string | null;
  area: string | null;
  clubs: number;
  clubsMeetingGoal: number;
  officersTrained: number;
};

/** Per area (division and area): clubs and clubs at the goal, in area order. */
export function areaBreakdown(
  rows: Pick<ClubStatusRow, "clubNumber" | "division" | "area" | "meetsGoal" | "trainedCount">[],
): AreaBreakdownRow[] {
  const byArea = new Map<string, AreaBreakdownRow>();
  for (const row of rows) {
    if (!row.clubNumber) continue;
    const key = areaKey(row) || "?";
    const entry = byArea.get(key) ?? {
      key,
      division: normalizePlace("division", row.division),
      area: normalizePlace("area", row.area),
      clubs: 0,
      clubsMeetingGoal: 0,
      officersTrained: 0,
    };
    entry.clubs += 1;
    if (row.meetsGoal) entry.clubsMeetingGoal += 1;
    entry.officersTrained += row.trainedCount;
    byArea.set(key, entry);
  }
  return [...byArea.values()].sort((a, b) =>
    a.key.localeCompare(b.key, undefined, { numeric: true }),
  );
}

/** The leader view's tiles: clubs at the goal, officer roles trained, clubs needing help. */
export function leaderSummary(
  rows: Pick<ClubStatusRow, "clubNumber" | "meetsGoal" | "trainedCount">[],
) {
  const clubs = rows.filter((row) => row.clubNumber);
  return {
    clubs: clubs.length,
    clubsMeetingGoal: clubs.filter((row) => row.meetsGoal).length,
    officersTrained: clubs.reduce((sum, row) => sum + row.trainedCount, 0),
    clubsNeedingHelp: clubs.filter((row) => !row.meetsGoal).length,
    goal: OFFICERS_TRAINED_GOAL,
  };
}

/** The club with this number among the rows, or null. */
export function findClubRow<T extends Pick<ClubStatusRow, "clubNumber">>(
  rows: T[],
  clubNumber: string,
): T | null {
  const wanted = canonicalClubNumber(clubNumber);
  if (!wanted) return null;
  return rows.find((row) => row.clubNumber === wanted) ?? null;
}

// --- Database ---------------------------------------------------------------------------------

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

/** A user's scopes, from the database (never the session). */
export async function loadLeaderScopes(userId: string): Promise<LeaderScope[]> {
  const prisma = await db();
  const scopes = await prisma.leaderScope.findMany({
    where: { userId },
    orderBy: [{ district: "asc" }, { division: "asc" }, { area: "asc" }, { createdAt: "asc" }],
    select: { id: true, level: true, district: true, division: true, area: true },
  });
  return scopes;
}

/**
 * The officer-training status of every club inside the scopes for a round: the same rows as the
 * admin Clubs report (loadClubStatus), one district at a time, narrowed to the scopes. The
 * district's club list comes from the reports API when it can be reached.
 */
export async function loadScopedClubStatus(scopes: LeaderScopeFields[], round: RoundDates) {
  const districts = scopeDistricts(scopes);
  const results = await Promise.all(
    districts.map((district) => loadClubStatus({ round, filters: { district } })),
  );
  const rows = sortByRisk(
    rowsInScopes(
      results.flatMap((result) => result.rows),
      scopes,
    ),
  );
  const unavailableDistricts = results.flatMap((result) => result.official.unavailableDistricts);
  const official = {
    state: (districts.length === 0 ? "none" : unavailableDistricts.length ? "unavailable" : "ok") as
      | "ok"
      | "unavailable"
      | "none",
    districts,
    unavailableDistricts,
    asOf: oldestAsOf(results.map((result) => result.official.asOf)),
  };
  return { rows, official };
}

/** The rounds and the one to show: `roundId` when it exists, else the admin report's default. */
export async function pickLeaderRound(roundId?: string | null) {
  const timeZone = getTimeZone();
  const rounds = await listRounds();
  const round =
    rounds.find((item) => item.id === roundId) ?? defaultReportRound(rounds, new Date(), timeZone);
  return { rounds, round, timeZone };
}

/** The rows in one area ("D01", see areaKey); every row when `key` is empty. */
export function filterToArea<T extends Pick<ClubPlace, "division" | "area">>(
  rows: T[],
  key: string | null | undefined,
): T[] {
  const wanted = key?.trim().toUpperCase();
  if (!wanted) return rows;
  return rows.filter((row) => areaKey(row) === wanted);
}

/**
 * Everything the leader view and its CSV export show, for a signed-in user: null when they have
 * no leader scope. `areaFilter` is kept only when it's one of the areas in scope.
 */
export async function loadLeaderView(
  userId: string,
  query: { roundId?: string | null; area?: string | null } = {},
) {
  const scopes = distinctScopes(await loadLeaderScopes(userId));
  if (scopes.length === 0) return null;
  const { rounds, round, timeZone } = await pickLeaderRound(query.roundId);
  if (!round) return { scopes, rounds, round: null, timeZone } as const;

  const { rows, official } = await loadScopedClubStatus(scopes, round);
  const areas = areaBreakdown(rows);
  const wanted = query.area?.trim().toUpperCase() ?? "";
  const areaFilter = areas.some((item) => item.key === wanted) ? wanted : "";
  return {
    scopes,
    rounds,
    round,
    timeZone,
    rows,
    official,
    areas,
    areaFilter,
    visible: filterToArea(rows, areaFilter),
  } as const;
}

/**
 * Whether a leader may act on a club (remind its officers, keep notes on it): "no_scope" when
 * they have no leader scope, "not_in_scope" when the club isn't inside one, else the club's row.
 * The club's place comes from the reports API's listing, else TLI's records, for `round`; never
 * from the request.
 */
export async function loadLeaderClub(
  userId: string,
  clubNumber: string,
  round: RoundDates,
): Promise<
  | { state: "no_scope" }
  | { state: "not_in_scope" }
  | { state: "ok"; club: ClubStatusRow & { clubNumber: string } }
> {
  const scopes = distinctScopes(await loadLeaderScopes(userId));
  if (scopes.length === 0) return { state: "no_scope" };
  const { rows } = await loadScopedClubStatus(scopes, round);
  const club = findClubRow(rows, clubNumber);
  if (!club?.clubNumber) return { state: "not_in_scope" };
  return { state: "ok", club: { ...club, clubNumber: club.clubNumber } };
}
