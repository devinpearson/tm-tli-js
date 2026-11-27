/**
 * The admin Users list at district scale (/admin/users and GET /api/admin/users): search,
 * filters, sort and paging, all in the database; and the admin's correction of someone's club
 * and officer role (PATCH /api/admin/users/:id) after club elections.
 *
 * The query parsing, the Prisma `where` and the audit summaries are pure and unit-tested; prisma
 * is imported where it's used.
 */

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { canonicalClubNumber } from "@/lib/clubs";
import { OFFICER_ROLES } from "@/lib/constants";
import { getLessonPercent } from "@/lib/courses";
import { normalizePlace } from "@/lib/leader-scopes";
import { formatOfficerRoles } from "@/lib/officer-roles";
import { type Pagination, paginate, parsePage } from "@/lib/reports";

export const USERS_PAGE_SIZE = 50;

/** Most rows the API gives in one page (the merge search asks for a few). */
export const USERS_MAX_PAGE_SIZE = 100;

export const USER_SORTS = ["name", "newest"] as const;
export type UserSort = (typeof USER_SORTS)[number];

export const USER_SORT_LABELS: Record<UserSort, string> = {
  name: "Name (A–Z)",
  newest: "Newest first",
};

/** The officer-role filter's value for "no role on the profile". */
export const NO_OFFICER_ROLE = "none";

const QUERY_MAX_LENGTH = 100;

export type UserListQuery = {
  /** Free text: name, email, member number, club number or club name. */
  q: string;
  role: "" | "ADMIN" | "LEARNER";
  /** An OFFICER_ROLES value, NO_OFFICER_ROLE, or "" for any. */
  officerRole: string;
  district: string;
  division: string;
  area: string;
  /** Canonical club number, or "". */
  club: string;
  /** Only people with an Area / Division / District leader scope. */
  leader: boolean;
  sort: UserSort;
  page: number;
};

export const EMPTY_USER_QUERY: UserListQuery = {
  q: "",
  role: "",
  officerRole: "",
  district: "",
  division: "",
  area: "",
  club: "",
  leader: false,
  sort: "name",
  page: 1,
};

type QueryInput = URLSearchParams | Record<string, string | string[] | undefined>;

function read(input: QueryInput, key: string): string {
  const value = input instanceof URLSearchParams ? input.get(key) : input[key];
  const first = Array.isArray(value) ? value[0] : value;
  return (first ?? "").trim().slice(0, QUERY_MAX_LENGTH);
}

/**
 * The list's search params, tidied: unknown roles and sorts are ignored rather than refused (a
 * hand-edited URL still shows a list), places are normalised the way profiles store them.
 */
export function parseUserListQuery(input: QueryInput): UserListQuery {
  const role = read(input, "role").toUpperCase();
  const officerRole = read(input, "officerRole");
  const sort = read(input, "sort");
  const leader = read(input, "leader");
  return {
    q: read(input, "q").replace(/\s+/g, " "),
    role: role === "ADMIN" || role === "LEARNER" ? role : "",
    officerRole:
      officerRole === NO_OFFICER_ROLE || (OFFICER_ROLES as readonly string[]).includes(officerRole)
        ? officerRole
        : "",
    district: normalizePlace("district", read(input, "district")) ?? "",
    division: normalizePlace("division", read(input, "division")) ?? "",
    area: normalizePlace("area", read(input, "area")) ?? "",
    club: canonicalClubNumber(read(input, "club")) ?? "",
    leader: leader === "1" || leader === "true" || leader === "on",
    sort: (USER_SORTS as readonly string[]).includes(sort) ? (sort as UserSort) : "name",
    page: parsePage(read(input, "page")),
  };
}

/** The search params for a query (defaults left out), for links and the pager. */
export function userListQueryString(
  query: UserListQuery,
  overrides: Partial<UserListQuery> = {},
): string {
  const merged = { ...query, ...overrides };
  const params = new URLSearchParams();
  if (merged.q) params.set("q", merged.q);
  if (merged.role) params.set("role", merged.role);
  if (merged.officerRole) params.set("officerRole", merged.officerRole);
  if (merged.district) params.set("district", merged.district);
  if (merged.division) params.set("division", merged.division);
  if (merged.area) params.set("area", merged.area);
  if (merged.club) params.set("club", merged.club);
  if (merged.leader) params.set("leader", "1");
  if (merged.sort !== "name") params.set("sort", merged.sort);
  if (merged.page > 1) params.set("page", String(merged.page));
  return params.toString();
}

/** True when anything narrows the list (so the page can offer "Clear"). */
export function hasUserFilters(query: UserListQuery): boolean {
  return Boolean(
    query.q ||
      query.role ||
      query.officerRole ||
      query.district ||
      query.division ||
      query.area ||
      query.club ||
      query.leader,
  );
}

const insensitive = (value: string) => ({ equals: value, mode: "insensitive" as const });

/**
 * The Prisma filter for a query. Every word of the search must match one of name, email, member
 * number, club name or club number (case-insensitive), so "ann durban" finds Ann in a Durban club.
 * A word that is a club number with leading zeros also matches the canonical number.
 */
export function userListWhere(query: UserListQuery): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [];
  for (const word of query.q.split(" ").filter(Boolean)) {
    const contains = { contains: word, mode: "insensitive" as const };
    const either: Prisma.UserWhereInput[] = [
      { name: contains },
      { email: contains },
      { memberNumber: contains },
      { clubName: contains },
      { clubNumber: contains },
    ];
    const canonical = /^\d+$/.test(word) ? canonicalClubNumber(word) : null;
    if (canonical && canonical !== word) either.push({ clubNumber: canonical });
    and.push({ OR: either });
  }
  if (query.role) and.push({ role: query.role });
  if (query.officerRole === NO_OFFICER_ROLE) {
    and.push({ OR: [{ officerRole: null }, { officerRole: "" }] });
  } else if (query.officerRole) {
    // Main or additional role: a Secretary who is also Treasurer shows under both.
    and.push({
      OR: [
        { officerRole: query.officerRole },
        { additionalOfficerRoles: { has: query.officerRole } },
      ],
    });
  }
  if (query.district) and.push({ district: insensitive(query.district) });
  if (query.division) and.push({ division: insensitive(query.division) });
  if (query.area) and.push({ area: insensitive(query.area) });
  if (query.club) and.push({ clubNumber: query.club });
  if (query.leader) and.push({ leaderScopes: { some: {} } });
  return and.length > 0 ? { AND: and } : {};
}

export function userListOrderBy(sort: UserSort): Prisma.UserOrderByWithRelationInput[] {
  return sort === "newest"
    ? [{ createdAt: "desc" }, { id: "desc" }]
    : [{ name: "asc" }, { email: "asc" }, { id: "asc" }];
}

/** "Durban Speakers (#9682)", "Club #9682", or null. */
export function clubLabel(user: { clubNumber: string | null; clubName: string | null }) {
  if (!user.clubNumber) return null;
  return user.clubName ? `${user.clubName} (#${user.clubNumber})` : `Club #${user.clubNumber}`;
}

/** "District 74 · Division D · Area 01", or "" when none is known. */
export function placeLabel(place: {
  district: string | null;
  division: string | null;
  area: string | null;
}): string {
  return [
    place.district && `District ${place.district}`,
    place.division && `Division ${place.division}`,
    place.area && `Area ${place.area}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The later of two optional dates. */
export function latestDate(...dates: (Date | null | undefined)[]): Date | null {
  let latest: Date | null = null;
  for (const date of dates) {
    if (date && (!latest || date > latest)) latest = date;
  }
  return latest;
}

// --- Correcting club and officer role ------------------------------------------------------

export const adminProfileSchema = z.object({
  /** Empty for no club. Looked up like a profile's (resolveClubSelection). */
  clubNumber: z.string().trim().max(20, "A club number is digits only, for example 9682."),
  /** Only used with no club, or when club search is unavailable. */
  district: z.string().trim().max(10).optional(),
  officerRole: z.union([z.enum(OFFICER_ROLES), z.literal("")], {
    error: "Choose an officer role from the list.",
  }),
  /** Further roles (validateAdditionalOfficerRoles); left as they are when absent. */
  additionalOfficerRoles: z.array(z.string().max(100)).max(20).optional(),
});

export type AdminProfileInput = z.infer<typeof adminProfileSchema>;

export type ProfileFields = {
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  officerRole: string | null;
  additionalOfficerRoles?: string[];
};

function clubDescription(fields: ProfileFields): string {
  const club = clubLabel(fields);
  const place = placeLabel(fields);
  if (club) return place ? `${club}, ${place}` : club;
  return place ? `no club, ${place}` : "no club";
}

/**
 * The audit summary for an admin's correction, or null when nothing changed:
 * "Changed Ann <ann@…>'s club from Durban Speakers (#9682), District 74 · … to …; officer role
 * from Club Treasurer to Club President."
 */
export function profileChangeSummary(input: {
  user: { name: string | null; email: string };
  before: ProfileFields;
  after: ProfileFields;
}): string | null {
  const { before, after } = input;
  const changes: string[] = [];
  const clubBefore = clubDescription(before);
  const clubAfter = clubDescription(after);
  if (clubBefore !== clubAfter) changes.push(`club from ${clubBefore} to ${clubAfter}`);
  const roleBefore = formatOfficerRoles(before) || "no role";
  const roleAfter = formatOfficerRoles(after) || "no role";
  const several =
    (before.additionalOfficerRoles?.length ?? 0) + (after.additionalOfficerRoles?.length ?? 0) > 0;
  if (roleBefore !== roleAfter) {
    changes.push(`officer role${several ? "s" : ""} from ${roleBefore} to ${roleAfter}`);
  }
  if (changes.length === 0) return null;
  const name = input.user.name?.trim();
  const person = name ? `${name} <${input.user.email}>` : input.user.email;
  return `Changed ${person}'s ${changes.join("; ")}. Past completions and credits keep the club and role they were earned under.`;
}

// --- Database ------------------------------------------------------------------------------

export const adminUserSelect = {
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
  termLabel: true,
  role: true,
  createdAt: true,
  _count: { select: { leaderScopes: true } },
} as const satisfies Prisma.UserSelect;

export type AdminUserListItem = Prisma.UserGetPayload<{ select: typeof adminUserSelect }> & {
  lastActivityAt: Date | null;
};

/** One page of the list, with each person's last learning activity. */
export async function listUsersForAdmin(
  query: UserListQuery,
  pageSize = USERS_PAGE_SIZE,
): Promise<{ users: AdminUserListItem[]; pagination: Pagination }> {
  const { prisma } = await import("@/lib/prisma");
  const where = userListWhere(query);
  const pagination = paginate(await prisma.user.count({ where }), query.page, pageSize);
  const users = await prisma.user.findMany({
    where,
    orderBy: userListOrderBy(query.sort),
    skip: pagination.offset,
    take: pagination.pageSize,
    select: adminUserSelect,
  });

  // Last activity: the latest lesson or course progress write, for just this page's people.
  const ids = users.map((user) => user.id);
  const [lessons, courses] =
    ids.length === 0
      ? [[], []]
      : await Promise.all([
          prisma.lessonProgress.groupBy({
            by: ["userId"],
            where: { userId: { in: ids } },
            _max: { updatedAt: true },
          }),
          prisma.courseProgress.groupBy({
            by: ["userId"],
            where: { userId: { in: ids } },
            _max: { updatedAt: true },
          }),
        ]);
  const lessonAt = new Map(lessons.map((row) => [row.userId, row._max.updatedAt]));
  const courseAt = new Map(courses.map((row) => [row.userId, row._max.updatedAt]));

  return {
    users: users.map((user) => ({
      ...user,
      lastActivityAt: latestDate(lessonAt.get(user.id), courseAt.get(user.id)),
    })),
    pagination,
  };
}

// --- Training history ----------------------------------------------------------------------

/** A course's percent from a person's lesson progress (required lessons only, as reports do). */
export function coursePercentFor(
  lessons: { id: string; type: "VIDEO" | "READING" | "QUIZ"; durationSeconds: number }[],
  progress: Map<string, { playedSeconds: number; completed: boolean }>,
): number {
  if (lessons.length === 0) return 0;
  const total = lessons.reduce(
    (sum, lesson) => sum + getLessonPercent(lesson, progress.get(lesson.id)),
    0,
  );
  return Math.round(total / lessons.length);
}

/**
 * Everything an admin sees of someone's training on their page: each course they started with
 * its status and percent, every completion (with the round it counts for and its certificate
 * code) and their best quiz scores.
 */
export async function loadTrainingHistory(userId: string) {
  const { prisma } = await import("@/lib/prisma");
  const [progress, lessons, completions, quizBest, rounds] = await Promise.all([
    prisma.courseProgress.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        status: true,
        completedAt: true,
        updatedAt: true,
        attestation: { select: { id: true } },
        course: {
          select: {
            id: true,
            title: true,
            modules: {
              select: {
                lessons: {
                  where: { required: true },
                  select: { id: true, type: true, durationSeconds: true },
                },
              },
            },
          },
        },
      },
    }),
    prisma.lessonProgress.findMany({
      where: { userId },
      select: { lessonId: true, playedSeconds: true, completed: true },
    }),
    prisma.courseCompletion.findMany({
      where: { userId },
      orderBy: { completedAt: "desc" },
      select: {
        id: true,
        courseTitle: true,
        completedAt: true,
        certificateCode: true,
        clubNumber: true,
        clubName: true,
        officerRole: true,
        additionalOfficerRoles: true,
      },
    }),
    prisma.quizAttempt.groupBy({
      by: ["lessonId"],
      where: { userId },
      _max: { scorePercent: true },
      _count: { _all: true },
    }),
    prisma.trainingRound.findMany({
      select: { id: true, name: true, startsOn: true, endsOn: true },
      orderBy: { startsOn: "asc" },
    }),
  ]);

  const lessonMap = new Map(lessons.map((row) => [row.lessonId, row]));
  const quizLessons =
    quizBest.length === 0
      ? []
      : await prisma.lesson.findMany({
          where: { id: { in: quizBest.map((row) => row.lessonId) } },
          select: {
            id: true,
            title: true,
            passPercent: true,
            module: { select: { course: { select: { title: true } } } },
          },
        });
  const quizLessonMap = new Map(quizLessons.map((lesson) => [lesson.id, lesson]));
  const { findRoundForDate } = await import("@/lib/certificates");

  return {
    courses: progress.map((row) => ({
      id: row.id,
      courseId: row.course.id,
      courseTitle: row.course.title,
      status: row.status,
      percent:
        row.status === "COMPLETED"
          ? 100
          : coursePercentFor(
              row.course.modules.flatMap((module) => module.lessons),
              lessonMap,
            ),
      attested: row.attestation !== null,
      completedAt: row.completedAt,
      updatedAt: row.updatedAt,
    })),
    completions: completions.map((completion) => ({
      ...completion,
      roundName: findRoundForDate(rounds, completion.completedAt)?.name ?? null,
    })),
    quizzes: quizBest
      .map((row) => {
        const lesson = quizLessonMap.get(row.lessonId);
        return {
          lessonId: row.lessonId,
          lessonTitle: lesson?.title ?? "Quiz",
          courseTitle: lesson?.module.course.title ?? "",
          bestScore: row._max.scorePercent ?? 0,
          passPercent: lesson?.passPercent ?? 0,
          attempts: row._count._all,
        };
      })
      .sort(
        (a, b) =>
          a.courseTitle.localeCompare(b.courseTitle) || a.lessonTitle.localeCompare(b.lessonTitle),
      ),
  };
}
