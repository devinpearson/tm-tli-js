/**
 * Direct access to the e2e database, for setting up what a test needs (users, courses,
 * completions) without going through screens another test already covers.
 */
import { randomInt } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Role } from "@prisma/client";

import { DATABASE_URL } from "./env";

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: DATABASE_URL }),
});

/** Short and unique within a run, for emails, member numbers, titles and slugs. */
export function uniqueId(): string {
  return `${Date.now().toString(36)}${randomInt(36 ** 4)
    .toString(36)
    .padStart(4, "0")}`;
}

/** A member number nobody else in the run has. */
export function uniqueMemberNumber(): string {
  return `9${Date.now().toString().slice(-8)}${randomInt(1000).toString().padStart(3, "0")}`;
}

export const VIDEO_URL = "/videos/Big_Buck_Bunny_1080_10s_1MB.mp4";
export const VIDEO_SECONDS = 10;

/** A user who already has an account (registration has its own test). */
export async function createUser(options: { email?: string; name?: string; role?: Role } = {}) {
  const id = uniqueId();
  return prisma.user.create({
    data: {
      email: options.email ?? `learner-${id}@example.test`,
      name: options.name ?? `E2E Learner ${id}`,
      memberNumber: uniqueMemberNumber(),
      role: options.role ?? "LEARNER",
      emailVerified: new Date(),
      termsVersion: "e2e",
      termsAcceptedAt: new Date(),
    },
  });
}

/** The admin in ADMIN_EMAILS; created once per database. */
export async function ensureAdmin(email: string) {
  return prisma.user.upsert({
    where: { email },
    update: { role: "ADMIN" },
    create: {
      email,
      name: "E2E Admin",
      memberNumber: uniqueMemberNumber(),
      role: "ADMIN",
      emailVerified: new Date(),
    },
  });
}

export type SeededCourse = Awaited<ReturnType<typeof createCourse>>;

/**
 * A course with one module of three lessons: a 10-second MP4, a reading and a one-question quiz
 * (pass mark 100%). Completion needs 90% of the video, the reading marked read, the quiz passed
 * and the attestation.
 */
export async function createCourse(options: { published?: boolean } = {}) {
  const id = uniqueId();
  const course = await prisma.course.create({
    data: {
      title: `E2E Course ${id}`,
      slug: `e2e-course-${id}`,
      objectives: "Learn what an end-to-end test checks.",
      estimatedMinutes: 5,
      published: options.published ?? true,
      minWatchPercent: 90,
      requireAttestation: true,
      modules: {
        create: {
          title: "Getting started",
          sortOrder: 0,
          lessons: {
            create: [
              {
                title: "Welcome video",
                type: "VIDEO",
                mediaType: "LOCAL",
                videoUrl: VIDEO_URL,
                durationSeconds: VIDEO_SECONDS,
                sortOrder: 0,
              },
              {
                title: "Club officer roles",
                type: "READING",
                body: "## The roles\n\nEvery club has a President, Vice Presidents, a Secretary, a Treasurer and a Sergeant at Arms.",
                sortOrder: 1,
              },
              {
                title: "Check your knowledge",
                type: "QUIZ",
                passPercent: 100,
                sortOrder: 2,
                questions: {
                  create: {
                    prompt: "Who leads the club executive committee?",
                    options: {
                      create: [
                        { text: "The Treasurer", correct: false, sortOrder: 0 },
                        { text: "The President", correct: true, sortOrder: 1 },
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
      },
    },
  });
  return course;
}

const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function certificateCode(): string {
  const block = () =>
    Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return `TLI-${block()}-${block()}`;
}

/** Records that a user completed a course, as src/lib/completions.ts would. */
export async function recordCompletion(userId: string, courseId: string) {
  const [user, course] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    prisma.course.findUniqueOrThrow({ where: { id: courseId } }),
  ]);
  const completedAt = new Date();
  await prisma.courseProgress.upsert({
    where: { userId_courseId: { userId, courseId } },
    update: { status: "COMPLETED", completedAt },
    create: { userId, courseId, status: "COMPLETED", completedAt },
  });
  return prisma.courseCompletion.create({
    data: {
      userId,
      courseId,
      courseTitle: course.title,
      completedAt,
      certificateCode: certificateCode(),
      name: user.name,
      memberNumber: user.memberNumber,
    },
  });
}
