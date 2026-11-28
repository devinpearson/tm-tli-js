/**
 * The district's expected leader roster (backlog 7.7): one Area Director per area and one Division
 * Director per division, as the reports API lists them, plus the District Director, Program
 * Quality Director and Club Growth Director. The 85% target is measured against these positions,
 * so a leader who never registered on TLI counts as untrained instead of shrinking the
 * denominator.
 *
 * The reports API lists divisions and areas but not who leads them, so people are placed on
 * positions from TLI:
 * - an Area or Division position is held by whoever has leader access (a LeaderScope) for it;
 *   with nobody there, by someone whose profile says Area (or Division) Director and whose club
 *   is in that area (or division);
 * - a district position by whoever's profile names that role in that district.
 * A position with nobody on it is "Not on TLI". Leaders who fit no listed position (a District
 * leader scope, an area the listing doesn't have) stay on the per-person list only.
 *
 * Pure apart from loadLeaderRoster at the bottom.
 */

import {
  type LeaderScopeFields,
  normalizePlace,
  scopeIncludes,
  scopeLabel,
} from "@/lib/leader-scopes";
import {
  coursesForRole,
  DISTRICT_LEADER_ROLES,
  LEADER_TRAINED_TARGET_PERCENT,
  type LeaderTrackRole,
  type LeaderTrackRow,
  type LeaderTrackStatus,
  type TrackCourse,
} from "@/lib/leader-track";

export type RosterPositionKind = "AREA" | "DIVISION" | "DISTRICT";

/** A position's state: a leader-track status, or nobody on TLI holds it. */
export type RosterStatus = LeaderTrackStatus | "not_on_tli";

export const ROSTER_STATUS_LABELS: Record<RosterStatus, string> = {
  trained: "Trained",
  in_progress: "In progress",
  not_started: "Not started",
  no_courses: "No course for this role yet",
  not_on_tli: "Not on TLI",
};

export type RosterHolder = {
  userId: string;
  name: string;
  status: LeaderTrackStatus;
  /** "scope": has leader access for it; "profile": their profile's role and club place it. */
  via: "scope" | "profile";
};

export type RosterPosition = {
  /** "74:AREA:D:01", "74:DIVISION:D", "74:DISTRICT:Program Quality Director". */
  key: string;
  kind: RosterPositionKind;
  role: LeaderTrackRole;
  district: string;
  division: string | null;
  area: string | null;
  /** "Area D01 Director", "Division D Director", "Program Quality Director". */
  label: string;
  holders: RosterHolder[];
  status: RosterStatus;
};

export type ListedPlace = {
  district: string | null;
  division: string | null;
  area: string | null;
};

const DISTRICT_ROLES = DISTRICT_LEADER_ROLES.slice(2) as LeaderTrackRole[];

const compare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/**
 * The positions for the listed clubs' places: the district trio per district, then a Division
 * Director per division and an Area Director per area, in order.
 */
export function rosterPositions(
  places: ListedPlace[],
): Omit<RosterPosition, "holders" | "status">[] {
  const districts = new Set<string>();
  const divisions = new Map<string, { district: string; division: string }>();
  const areas = new Map<string, { district: string; division: string; area: string }>();
  for (const place of places) {
    const district = normalizePlace("district", place.district);
    if (!district) continue;
    districts.add(district);
    const division = normalizePlace("division", place.division);
    if (!division) continue;
    divisions.set(`${district}:${division}`, { district, division });
    const area = normalizePlace("area", place.area);
    if (area) areas.set(`${district}:${division}:${area}`, { district, division, area });
  }

  const positions: Omit<RosterPosition, "holders" | "status">[] = [];
  for (const district of [...districts].sort(compare)) {
    for (const role of DISTRICT_ROLES) {
      positions.push({
        key: `${district}:DISTRICT:${role}`,
        kind: "DISTRICT",
        role,
        district,
        division: null,
        area: null,
        label: role,
      });
    }
    const inDistrict = [...divisions.values()]
      .filter((item) => item.district === district)
      .sort((a, b) => compare(a.division, b.division));
    for (const { division } of inDistrict) {
      const scope: LeaderScopeFields = { level: "DIVISION", district, division, area: null };
      positions.push({
        key: `${district}:DIVISION:${division}`,
        kind: "DIVISION",
        role: "Division Director",
        district,
        division,
        area: null,
        label: scopeLabel(scope),
      });
      const inDivision = [...areas.values()]
        .filter((item) => item.district === district && item.division === division)
        .sort((a, b) => compare(a.area, b.area));
      for (const { area } of inDivision) {
        positions.push({
          key: `${district}:AREA:${division}:${area}`,
          kind: "AREA",
          role: "Area Director",
          district,
          division,
          area,
          label: scopeLabel({ level: "AREA", district, division, area }),
        });
      }
    }
  }
  return positions;
}

function roleStatus(row: LeaderTrackRow, role: LeaderTrackRole): LeaderTrackStatus | null {
  return row.roles.find((item) => item.role === role)?.status ?? null;
}

/** The leader's scope exactly matches the position (not a wider one that contains it). */
function holdsByScope(row: LeaderTrackRow, position: Omit<RosterPosition, "holders" | "status">) {
  if (position.kind === "DISTRICT") return false;
  return row.scopes.some(
    (scope) =>
      scope.level === position.kind &&
      scopeIncludes(scope, position) &&
      (position.kind === "DIVISION" || normalizePlace("area", scope.area) === position.area),
  );
}

/** The profile names the role and the club sits in the position's place. */
function holdsByProfile(row: LeaderTrackRow, position: Omit<RosterPosition, "holders" | "status">) {
  if (roleStatus(row, position.role) === null) return false;
  if (normalizePlace("district", row.district) !== position.district) return false;
  if (position.kind === "DISTRICT") return true;
  // Someone with leader access is placed by it, not by their club.
  if (row.scopes.some((scope) => scope.level === position.kind)) return false;
  if (normalizePlace("division", row.division) !== position.division) return false;
  return position.kind === "DIVISION" || normalizePlace("area", row.area) === position.area;
}

const STATUS_RANK: Record<LeaderTrackStatus, number> = {
  trained: 0,
  in_progress: 1,
  not_started: 2,
  no_courses: 3,
};

/** A position's state from its holders: the furthest along of them, or "not_on_tli". */
export function positionStatus(
  holders: Pick<RosterHolder, "status">[],
  roleHasCourses: boolean,
): RosterStatus {
  if (!roleHasCourses) return "no_courses";
  if (holders.length === 0) return "not_on_tli";
  return [...holders].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status])[0].status;
}

/** The roster with who holds each position and how far they are. */
export function buildLeaderRoster(input: {
  places: ListedPlace[];
  rows: LeaderTrackRow[];
  courses: readonly TrackCourse[];
}): RosterPosition[] {
  return rosterPositions(input.places).map((position) => {
    const byScope = input.rows.filter((row) => holdsByScope(row, position));
    const holders: RosterHolder[] = (
      byScope.length > 0
        ? byScope.map((row) => ({ row, via: "scope" as const }))
        : input.rows
            .filter((row) => holdsByProfile(row, position))
            .map((row) => ({ row, via: "profile" as const }))
    ).map(({ row, via }) => ({
      userId: row.userId,
      name: row.name,
      // Their status for this role; a scope without the role on the profile still implies it.
      status: roleStatus(row, position.role) ?? row.status,
      via,
    }));
    const roleHasCourses = coursesForRole(position.role, input.courses).length > 0;
    return { ...position, holders, status: positionStatus(holders, roleHasCourses) };
  });
}

export type RosterSummary = {
  positions: number;
  /** Positions that can be trained (their role has a targeted course). */
  counted: number;
  trained: number;
  /** Whole percent rounded down, so 84.9% never shows as 85%; null when nothing is counted. */
  percent: number | null;
  target: number;
  meetsTarget: boolean;
  needed: number;
  notOnTli: number;
  byKind: {
    kind: RosterPositionKind;
    positions: number;
    /** Positions whose role has a course (the rest can't be trained yet). */
    counted: number;
    trained: number;
    notOnTli: number;
  }[];
};

export function summarizeRoster(
  positions: Pick<RosterPosition, "kind" | "status">[],
  target = LEADER_TRAINED_TARGET_PERCENT,
): RosterSummary {
  const counted = positions.filter((position) => position.status !== "no_courses");
  const trained = counted.filter((position) => position.status === "trained").length;
  const neededTotal = Math.ceil((counted.length * target) / 100);
  const kinds: RosterPositionKind[] = ["DISTRICT", "DIVISION", "AREA"];
  return {
    positions: positions.length,
    counted: counted.length,
    trained,
    percent: counted.length > 0 ? Math.floor((trained / counted.length) * 100) : null,
    target,
    meetsTarget: counted.length > 0 && trained >= neededTotal,
    needed: Math.max(0, neededTotal - trained),
    notOnTli: counted.filter((position) => position.status === "not_on_tli").length,
    byKind: kinds
      .map((kind) => {
        const ofKind = positions.filter((position) => position.kind === kind);
        return {
          kind,
          positions: ofKind.length,
          counted: ofKind.filter((position) => position.status !== "no_courses").length,
          trained: ofKind.filter((position) => position.status === "trained").length,
          notOnTli: ofKind.filter((position) => position.status === "not_on_tli").length,
        };
      })
      .filter((item) => item.positions > 0),
  };
}

export const ROSTER_KIND_LABELS: Record<RosterPositionKind, string> = {
  DISTRICT: "District leaders",
  DIVISION: "Division Directors",
  AREA: "Area Directors",
};

/** The Area Director positions inside a Division Director's division(s), for the leader page. */
export function areaPositionsFor(
  positions: RosterPosition[],
  scopes: LeaderScopeFields[],
): RosterPosition[] {
  const divisions = scopes.filter((scope) => scope.level === "DIVISION");
  return positions.filter(
    (position) =>
      position.kind === "AREA" && divisions.some((scope) => scopeIncludes(scope, position)),
  );
}

/** "Thabo Nkosi" / "Thabo Nkosi, Zanele M" / "Not on TLI". */
export function holdersLabel(position: Pick<RosterPosition, "holders">): string {
  if (position.holders.length === 0) return ROSTER_STATUS_LABELS.not_on_tli;
  return position.holders.map((holder) => holder.name).join(", ");
}

// --- Loading ---------------------------------------------------------------------------------

export type LeaderRosterState =
  | { state: "ok"; positions: RosterPosition[]; summary: RosterSummary; districts: string[] }
  | { state: "unavailable"; districts: string[] }
  | { state: "none" };

/**
 * The roster for the districts TLI's leaders are in (else every district TLI has people in), from
 * the reports API's listing. "unavailable" when the API can't be reached, "none" with no district.
 */
export async function loadLeaderRoster(
  rows: LeaderTrackRow[],
  courses: readonly TrackCourse[],
): Promise<LeaderRosterState> {
  const { listClubs } = await import("@/lib/clubs");
  const { MAX_LISTED_DISTRICTS } = await import("@/lib/club-status");
  const fromLeaders = rows.flatMap((row) => [
    row.district,
    ...row.scopes.map((scope) => scope.district),
  ]);
  let districts = [
    ...new Set(
      fromLeaders
        .map((value) => normalizePlace("district", value))
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  if (districts.length === 0) {
    const { prisma } = await import("@/lib/prisma");
    const users = await prisma.user.findMany({
      where: { district: { not: null } },
      distinct: ["district"],
      select: { district: true },
      take: MAX_LISTED_DISTRICTS * 4,
    });
    districts = [
      ...new Set(
        users
          .map((user) => normalizePlace("district", user.district))
          .filter((value): value is string => Boolean(value)),
      ),
    ];
  }
  districts = districts.sort(compare).slice(0, MAX_LISTED_DISTRICTS);
  if (districts.length === 0) return { state: "none" };

  try {
    const listings = await Promise.all(districts.map((district) => listClubs({ district })));
    const places = listings.flatMap((clubs) => clubs ?? []);
    const positions = buildLeaderRoster({ places, rows, courses });
    return { state: "ok", positions, summary: summarizeRoster(positions), districts };
  } catch (error) {
    const { logger } = await import("@/lib/logger");
    logger.warn("Listing the district's areas for the leader roster failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return { state: "unavailable", districts };
  }
}

/**
 * What the leader page shows about leaders' own training: the viewer's own row (null when they
 * hold no leader role), the courses they still have to finish, and, for a Division Director, the
 * Area Director positions in their division(s) with the roster state.
 */
export async function loadLeaderTrainingFor(userId: string, scopes: LeaderScopeFields[]) {
  const { loadLeaderTrack } = await import("@/lib/leader-track");
  const { rows, courses } = await loadLeaderTrack();
  const own = rows.find((row) => row.userId === userId) ?? null;
  const slugs = new Map(courses.map((course) => [course.id, course.slug ?? null]));
  const left = new Map<string, { id: string; title: string; slug: string | null }>();
  for (const course of own?.roles.flatMap((role) => role.courses) ?? []) {
    if (!course.done) left.set(course.id, { ...course, slug: slugs.get(course.id) ?? null });
  }
  const leadsDivision = scopes.some((scope) => scope.level === "DIVISION");
  const stillToFinish = [...left.values()];
  if (!leadsDivision) return { own, left: stillToFinish, areaDirectors: null };
  const roster = await loadLeaderRoster(rows, courses);
  if (roster.state !== "ok") {
    return { own, left: stillToFinish, areaDirectors: { state: roster.state } as const };
  }
  const positions = areaPositionsFor(roster.positions, scopes);
  return {
    own,
    left: stillToFinish,
    areaDirectors: { state: "ok", positions, summary: summarizeRoster(positions) } as const,
  };
}
