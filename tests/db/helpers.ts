/**
 * Helpers for the database-backed route tests (tests/db/*.dbtest.ts). The module mocks are
 * installed by tests/db/setup.ts, which reads the state below:
 *
 * - `signIn(user)` / `signOut()`: what `auth()` from @/lib/auth returns.
 * - `clubLookup`: what `getClub` from @/lib/clubs answers, instead of calling TM_API_URL.
 * - `clubList`: what `listClubs` answers; by default the reports API is "unavailable".
 * - `sentEmails`: every email the app sent, instead of printing it.
 */
import type { Course, Lesson, Prisma, Role, User } from "@prisma/client";
import type { Session } from "next-auth";

import {
  type Club,
  type ClubListScope,
  ClubLookupUnavailableError,
  type ListedClub,
} from "@/lib/clubs";
import type { EmailMessage } from "@/lib/email";
import { prisma } from "@/lib/prisma";

export { prisma };

type ClubLookup = (clubNumber: string) => Promise<Club | null>;
type ClubList = (scope: ClubListScope) => Promise<ListedClub[] | null>;

const unavailableClubList: ClubList = async () => {
  throw new ClubLookupUnavailableError("The reports API isn't reachable in tests");
};

export const testState: {
  session: Session | null;
  clubLookup: ClubLookup;
  clubList: ClubList;
  sentEmails: EmailMessage[];
  /** Work handed to next/server's after(); awaited after each test. */
  pendingTasks: Promise<unknown>[];
} = {
  session: null,
  clubLookup: async () => null,
  clubList: unavailableClubList,
  sentEmails: [],
  pendingTasks: [],
};

/** Resets the mocks' state; setup.ts calls it before each test. */
export function resetTestState() {
  testState.session = null;
  testState.clubLookup = async () => null;
  testState.clubList = unavailableClubList;
  testState.sentEmails = [];
  testState.pendingTasks = [];
}

/** Makes `auth()` return a session for this user. `role` defaults to the user's stored role. */
export function signIn(user: Pick<User, "id" | "email" | "role">, role: Role = user.role) {
  testState.session = {
    user: { id: user.id, email: user.email, role },
    expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  } as Session;
}

export function signOut() {
  testState.session = null;
}

/** Waits for emails and other after() work started by the requests so far. */
export async function settle() {
  while (testState.pendingTasks.length > 0) {
    const tasks = testState.pendingTasks.splice(0);
    await Promise.allSettled(tasks);
  }
}

// --- Requests ---------------------------------------------------------------------------------

const BASE = "http://localhost:3000";
let ipCounter = 0;

/**
 * A request as nginx would pass it on. Each gets its own client IP, so the in-memory rate limiters
 * (src/lib/rate-limit.ts) never see enough requests from one address to refuse them.
 */
export function jsonRequest(path: string, body: unknown, method = "POST"): Request {
  return new Request(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": nextIp() },
    body: JSON.stringify(body),
  });
}

export function request(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set("x-forwarded-for", nextIp());
  return new Request(`${BASE}${path}`, { ...init, headers });
}

function nextIp(): string {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
}

/** The second argument Next.js passes to a dynamic route handler. */
export function routeParams<T extends Record<string, string>>(params: T) {
  return { params: Promise.resolve(params) };
}

// --- Fixtures ---------------------------------------------------------------------------------

let sequence = 0;
function next() {
  sequence += 1;
  return sequence;
}

export function createUser(data: Partial<Prisma.UserCreateInput> = {}) {
  const n = next();
  return prisma.user.create({
    data: {
      name: `Learner ${n}`,
      email: `learner${n}@example.test`,
      memberNumber: `PN-${100000 + n}`,
      ...data,
    },
  });
}

export function createAdmin(data: Partial<Prisma.UserCreateInput> = {}) {
  return createUser({ role: "ADMIN", name: `Admin ${sequence + 1}`, ...data });
}

type LessonSpec = Partial<Omit<Prisma.LessonCreateWithoutModuleInput, "sortOrder">>;

/**
 * A course with one module and the given lessons (default: one 4-second lesson, short enough for
 * a learner's first progress request to complete it; see FIRST_REQUEST_CREDIT_SECONDS).
 */
export async function createCourse(
  options: Partial<Omit<Prisma.CourseCreateInput, "modules">> & { lessons?: LessonSpec[] } = {},
): Promise<Course & { lessons: Lesson[] }> {
  const { lessons = [{}], ...courseData } = options;
  const n = next();
  const course = await prisma.course.create({
    data: {
      title: `Course ${n}`,
      slug: `course-${n}`,
      published: true,
      requireAttestation: false,
      ...courseData,
      modules: {
        create: {
          title: "Module 1",
          sortOrder: 0,
          lessons: {
            create: lessons.map((lesson, index) => ({
              title: `Lesson ${index + 1}`,
              mediaType: "LOCAL" as const,
              videoUrl: `/videos/lesson-${index + 1}.mp4`,
              durationSeconds: 4,
              ...lesson,
              sortOrder: index,
            })),
          },
        },
      },
    },
    include: { modules: { include: { lessons: { orderBy: { sortOrder: "asc" } } } } },
  });
  const { modules, ...rest } = course;
  return { ...rest, lessons: modules.flatMap((module) => module.lessons) };
}

/** Marks lessons fully watched, as if the learner had played them through. */
export async function watchLessons(
  userId: string,
  lessons: Pick<Lesson, "id" | "durationSeconds">[],
) {
  for (const lesson of lessons) {
    await prisma.lessonProgress.create({
      data: {
        userId,
        lessonId: lesson.id,
        playedSeconds: lesson.durationSeconds,
        maxPositionSeconds: lesson.durationSeconds,
        percentComplete: 100,
        completed: true,
        updatedAt: new Date(Date.now() - 60_000),
      },
    });
  }
}

/** A finished CourseProgress plus its CourseCompletion, as completeCourse would leave them. */
export async function createCompletion(
  user: User,
  course: Course,
  completedAt: Date,
  certificateCode = `TLI-${String(next()).padStart(4, "0")}-AAAA`,
) {
  const progress = await prisma.courseProgress.upsert({
    where: { userId_courseId: { userId: user.id, courseId: course.id } },
    create: { userId: user.id, courseId: course.id, status: "COMPLETED", completedAt },
    update: { status: "COMPLETED", completedAt },
  });
  const completion = await prisma.courseCompletion.create({
    data: {
      userId: user.id,
      courseId: course.id,
      courseTitle: course.title,
      completedAt,
      certificateCode,
      name: user.name,
      memberNumber: user.memberNumber,
      clubNumber: user.clubNumber,
      district: user.district,
      officerRole: user.officerRole,
      additionalOfficerRoles: user.additionalOfficerRoles,
    },
  });
  return { progress, completion };
}

/** A @db.Date value `days` from today (UTC). */
export function dayFromToday(days: number): Date {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}
