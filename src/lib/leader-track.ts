/**
 * The district-leader track (backlog 6.9): Area and Division Directors' (and the district trio's)
 * own training, rolled up against the district's 85% target.
 *
 * Who is a district leader:
 * - anyone whose officer role, main or additional, is a district role (DISTRICT_LEADER_ROLES);
 * - anyone with a LeaderScope: an AREA scope makes them an Area Director, a DIVISION scope a
 *   Division Director, and a DISTRICT scope a "District leader" unless their profile names a
 *   district role.
 *
 * What "trained" means: for each leader role they hold, they have finished (a CourseCompletion,
 * at any time) every published course targeted at that role (Course.targetRoles). Courses for
 * everyone don't count here. A "District leader" (district scope, no district role on the
 * profile) is measured against the courses for the district trio (District Director, Program
 * Quality Director, Club Growth Director), all of them. A role with no targeted course yet can't
 * be trained, so people with only such roles are listed but left out of the percentage.
 *
 * The rules are pure (and unit-tested); loadLeaderTrack at the bottom reads the database.
 */

import { csvDocument } from "@/lib/csv";
import {
  LEADER_LEVEL_LABELS,
  type LeaderScopeFields,
  scopeLabelWithDistrict,
} from "@/lib/leader-scopes";
import { officerRolesOf, type RoleHolder } from "@/lib/officer-roles";

/** The district's goal: this share of its leaders trained. */
export const LEADER_TRAINED_TARGET_PERCENT = 85;

/** District leader roles from OFFICER_ROLES, in order. */
export const DISTRICT_LEADER_ROLES = [
  "Area Director",
  "Division Director",
  "District Director",
  "Program Quality Director",
  "Club Growth Director",
] as const;

/** Someone with a district scope whose profile doesn't say which district role they hold. */
export const DISTRICT_LEADER_ROLE = LEADER_LEVEL_LABELS.DISTRICT;

/** The roles the track reports on, in order. */
export const LEADER_TRACK_ROLES = [...DISTRICT_LEADER_ROLES, DISTRICT_LEADER_ROLE] as const;
export type LeaderTrackRole = (typeof LEADER_TRACK_ROLES)[number];

const DISTRICT_TRIO: readonly string[] = DISTRICT_LEADER_ROLES.slice(2);

export type LeaderTrackStatus = "trained" | "in_progress" | "not_started" | "no_courses";

export const LEADER_TRACK_STATUS_LABELS: Record<LeaderTrackStatus, string> = {
  trained: "Trained",
  in_progress: "In progress",
  not_started: "Not started",
  no_courses: "No course for this role yet",
};

export type LeaderPerson = RoleHolder & {
  userId: string;
  name: string;
  email: string;
  memberNumber: string;
  district: string | null;
  division: string | null;
  area: string | null;
  scopes: LeaderScopeFields[];
};

export type TrackCourse = {
  id: string;
  title: string;
  targetRoles: readonly string[];
  /** For linking to the course; optional so tests can leave it out. */
  slug?: string;
};

export type LeaderRoleResult = {
  role: LeaderTrackRole;
  status: LeaderTrackStatus;
  courses: { id: string; title: string; done: boolean }[];
};

export type LeaderTrackRow = {
  userId: string;
  name: string;
  email: string;
  memberNumber: string;
  district: string | null;
  division: string | null;
  area: string | null;
  /** Their leader roles and how each stands. */
  roles: LeaderRoleResult[];
  /** "Area D01 Director, District 74", ... */
  scopeLabels: string[];
  /** Their leader access, for placing them on the roster (src/lib/leader-roster.ts). */
  scopes: LeaderScopeFields[];
  status: LeaderTrackStatus;
  coursesDone: number;
  coursesTotal: number;
};

export type LeaderTrackRoleSummary = {
  role: LeaderTrackRole;
  leaders: number;
  trained: number;
  /** Whole percent of `leaders`; null when the role has no targeted course (or nobody). */
  percent: number | null;
  courses: number;
};

export type LeaderTrackSummary = {
  /** Leaders who can be trained (at least one of their roles has a targeted course). */
  counted: number;
  trained: number;
  /** Whole percent, rounded down so 84.9% never shows as 85%; null when nobody is counted. */
  percent: number | null;
  target: number;
  meetsTarget: boolean;
  /** More leaders to train to reach the target; 0 once met. */
  needed: number;
  /** Listed but not counted: none of their roles has a targeted course yet. */
  uncounted: number;
  byRole: LeaderTrackRoleSummary[];
};

function leaderRole(value: string): LeaderTrackRole | null {
  const wanted = value.trim().toLowerCase();
  return DISTRICT_LEADER_ROLES.find((role) => role.toLowerCase() === wanted) ?? null;
}

/** A person's leader roles: district roles on the profile plus the ones their scopes imply. */
export function leaderRolesOf(person: Pick<LeaderPerson, keyof RoleHolder | "scopes">) {
  const roles = new Set<LeaderTrackRole>();
  for (const value of officerRolesOf(person)) {
    const role = leaderRole(value);
    if (role) roles.add(role);
  }
  for (const scope of person.scopes) {
    if (scope.level === "AREA") roles.add("Area Director");
    else if (scope.level === "DIVISION") roles.add("Division Director");
  }
  const hasTrio = [...roles].some((role) => DISTRICT_TRIO.includes(role));
  if (person.scopes.some((scope) => scope.level === "DISTRICT") && !hasTrio) {
    roles.add(DISTRICT_LEADER_ROLE);
  }
  return LEADER_TRACK_ROLES.filter((role) => roles.has(role));
}

/** The published courses a role is measured against (see the module comment). */
export function coursesForRole(role: LeaderTrackRole, courses: readonly TrackCourse[]) {
  const targets = role === DISTRICT_LEADER_ROLE ? DISTRICT_TRIO : [role];
  return courses.filter((course) => course.targetRoles.some((target) => targets.includes(target)));
}

function pairKey(userId: string, courseId: string) {
  return `${userId}:${courseId}`;
}

/** Keys for the `finished` and `started` sets: "<userId>:<courseId>". */
export { pairKey as leaderCourseKey };

function combine(statuses: LeaderTrackStatus[]): LeaderTrackStatus {
  const counted = statuses.filter((status) => status !== "no_courses");
  if (counted.length === 0) return "no_courses";
  if (counted.every((status) => status === "trained")) return "trained";
  if (counted.some((status) => status !== "not_started")) return "in_progress";
  return "not_started";
}

/**
 * One row per leader. `finished` holds "<userId>:<courseId>" for every course someone has a
 * completion of; `started` for every course they've opened (CourseProgress). Rows: not trained
 * first, then by name.
 */
export function buildLeaderTrack(input: {
  people: LeaderPerson[];
  courses: TrackCourse[];
  finished: ReadonlySet<string>;
  started?: ReadonlySet<string>;
}): LeaderTrackRow[] {
  const started = input.started ?? new Set<string>();
  const rows: LeaderTrackRow[] = [];
  for (const person of input.people) {
    const roleNames = leaderRolesOf(person);
    if (roleNames.length === 0) continue;
    const roles = roleNames.map((role): LeaderRoleResult => {
      const courses = coursesForRole(role, input.courses).map((course) => ({
        id: course.id,
        title: course.title,
        done: input.finished.has(pairKey(person.userId, course.id)),
      }));
      let status: LeaderTrackStatus = "no_courses";
      if (courses.length > 0) {
        if (courses.every((course) => course.done)) status = "trained";
        else if (
          courses.some((course) => course.done || started.has(pairKey(person.userId, course.id)))
        ) {
          status = "in_progress";
        } else status = "not_started";
      }
      return { role, status, courses };
    });
    const distinct = new Map(roles.flatMap((role) => role.courses).map((c) => [c.id, c]));
    rows.push({
      userId: person.userId,
      name: person.name,
      email: person.email,
      memberNumber: person.memberNumber,
      district: person.district,
      division: person.division,
      area: person.area,
      roles,
      scopeLabels: person.scopes.map(scopeLabelWithDistrict),
      scopes: person.scopes,
      status: combine(roles.map((role) => role.status)),
      coursesDone: [...distinct.values()].filter((course) => course.done).length,
      coursesTotal: distinct.size,
    });
  }
  const order: Record<LeaderTrackStatus, number> = {
    not_started: 0,
    in_progress: 1,
    trained: 2,
    no_courses: 3,
  };
  return rows.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
}

function wholePercent(part: number, whole: number): number | null {
  return whole > 0 ? Math.floor((part / whole) * 100) : null;
}

/** The rollup: share of leaders trained against the target, overall and per role. */
export function summarizeLeaderTrack(
  rows: LeaderTrackRow[],
  courses: readonly TrackCourse[],
  target = LEADER_TRAINED_TARGET_PERCENT,
): LeaderTrackSummary {
  const counted = rows.filter((row) => row.status !== "no_courses");
  const trained = counted.filter((row) => row.status === "trained").length;
  const percent = wholePercent(trained, counted.length);
  const neededTotal = Math.ceil((counted.length * target) / 100);
  const byRole = LEADER_TRACK_ROLES.map((role): LeaderTrackRoleSummary => {
    const holders = rows.flatMap((row) => row.roles.filter((item) => item.role === role));
    const roleCourses = coursesForRole(role, courses).length;
    const trainedHolders = holders.filter((item) => item.status === "trained").length;
    return {
      role,
      leaders: holders.length,
      trained: trainedHolders,
      percent: roleCourses > 0 ? wholePercent(trainedHolders, holders.length) : null,
      courses: roleCourses,
    };
  }).filter((item) => item.leaders > 0);
  return {
    counted: counted.length,
    trained,
    percent,
    target,
    meetsTarget: counted.length > 0 && trained >= neededTotal,
    needed: Math.max(0, neededTotal - trained),
    uncounted: rows.length - counted.length,
    byRole,
  };
}

/** "Area Director: Trained; Division Director: In progress". */
export function leaderRolesText(row: Pick<LeaderTrackRow, "roles">): string {
  return row.roles
    .map((role) => `${role.role}: ${LEADER_TRACK_STATUS_LABELS[role.status]}`)
    .join("; ");
}

/** Courses still to finish, by title, each once. */
export function outstandingCourses(row: Pick<LeaderTrackRow, "roles">): string[] {
  const titles = row.roles.flatMap((role) =>
    role.courses.filter((c) => !c.done).map((c) => c.title),
  );
  return [...new Set(titles)];
}

export const LEADER_TRACK_CSV_HEADERS = [
  "Name",
  "Member number",
  "Email",
  "District",
  "Division",
  "Area",
  "Leader roles",
  "Leader access",
  "Status",
  "Courses done",
  "Courses for their roles",
  "Still to finish",
] as const;

/** The track as CSV, one row per leader. */
export function leaderTrackCsv(rows: LeaderTrackRow[]): string {
  return csvDocument(
    LEADER_TRACK_CSV_HEADERS,
    rows.map((row) => [
      row.name,
      row.memberNumber,
      row.email,
      row.district,
      row.division,
      row.area,
      leaderRolesText(row),
      row.scopeLabels.join("; "),
      LEADER_TRACK_STATUS_LABELS[row.status],
      row.coursesDone,
      row.coursesTotal,
      outstandingCourses(row).join("; "),
    ]),
  );
}

// --- Loading ---------------------------------------------------------------------------------

/**
 * Every district leader with how far they are, and the rollup. Reads people with a district role
 * (main or additional) or a leader scope, the published courses targeted at district roles, and
 * those people's completions and progress of them.
 */
export async function loadLeaderTrack() {
  const { prisma } = await import("@/lib/prisma");
  const roles = [...DISTRICT_LEADER_ROLES];
  const [users, courses] = await Promise.all([
    prisma.user.findMany({
      where: {
        OR: [
          { officerRole: { in: roles } },
          { additionalOfficerRoles: { hasSome: roles } },
          { leaderScopes: { some: {} } },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        memberNumber: true,
        district: true,
        division: true,
        area: true,
        officerRole: true,
        additionalOfficerRoles: true,
        leaderScopes: { select: { level: true, district: true, division: true, area: true } },
      },
    }),
    prisma.course.findMany({
      where: { published: true, targetRoles: { hasSome: roles } },
      orderBy: { title: "asc" },
      select: { id: true, title: true, slug: true, targetRoles: true },
    }),
  ]);

  const userIds = users.map((user) => user.id);
  const courseIds = courses.map((course) => course.id);
  const [completions, progress] =
    userIds.length && courseIds.length
      ? await Promise.all([
          prisma.courseCompletion.findMany({
            where: { userId: { in: userIds }, courseId: { in: courseIds } },
            distinct: ["userId", "courseId"],
            select: { userId: true, courseId: true },
          }),
          prisma.courseProgress.findMany({
            where: { userId: { in: userIds }, courseId: { in: courseIds } },
            select: { userId: true, courseId: true },
          }),
        ])
      : [[], []];

  const people: LeaderPerson[] = users.map(({ id, leaderScopes, ...user }) => ({
    ...user,
    userId: id,
    scopes: leaderScopes,
  }));
  const rows = buildLeaderTrack({
    people,
    courses,
    finished: new Set(
      completions.flatMap((row) => (row.courseId ? [pairKey(row.userId, row.courseId)] : [])),
    ),
    started: new Set(progress.map((row) => pairKey(row.userId, row.courseId))),
  });
  return { rows, courses, summary: summarizeLeaderTrack(rows, courses) };
}
