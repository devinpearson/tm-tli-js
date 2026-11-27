import { randomInt } from "node:crypto";
import { CourseProgressStatus, type Prisma } from "@prisma/client";
import { logger } from "@/lib/logger";

/**
 * Crockford base32: no I, L, O or U, so codes read aloud or typed from a printed certificate
 * don't get confused. It includes 0-9 and A-F, so the hex codes the backfill migration wrote are
 * valid too.
 */
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_PATTERN = /^TLI-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

/** A certificate code like TLI-7K3M-Q9TB: 40 random bits, unique-checked by the database. */
export function generateCertificateCode(random: (max: number) => number = randomInt): string {
  const part = () =>
    Array.from({ length: 4 }, () => CODE_ALPHABET[random(CODE_ALPHABET.length)]).join("");
  return `TLI-${part()}-${part()}`;
}

/**
 * Tidies a code someone typed: case, spaces, a missing prefix or dashes, and the letters Crockford
 * base32 reads as digits (O as 0, I and L as 1). Returns null if it can't be a certificate code.
 */
export function normalizeCertificateCode(input: string): string | null {
  const compact = input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/^TLI/, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (compact.length !== 8) return null;
  const code = `TLI-${compact.slice(0, 4)}-${compact.slice(4)}`;
  return CODE_PATTERN.test(code) ? code : null;
}

type Tx = Prisma.TransactionClient;

/**
 * Writes the CourseCompletion for a course that has just been completed, copying the learner's
 * details as they are now. Call it in the same transaction that sets CourseProgress.completedAt.
 */
export async function recordCompletion(
  tx: Tx,
  input: { userId: string; courseId: string; completedAt: Date },
) {
  const [user, course] = await Promise.all([
    tx.user.findUniqueOrThrow({ where: { id: input.userId } }),
    tx.course.findUniqueOrThrow({ where: { id: input.courseId }, select: { title: true } }),
  ]);

  return tx.courseCompletion.create({
    data: {
      userId: input.userId,
      courseId: input.courseId,
      courseTitle: course.title,
      completedAt: input.completedAt,
      // 40 random bits: a collision is vanishingly rare, and the unique index would reject it.
      certificateCode: generateCertificateCode(),
      name: user.name,
      memberNumber: user.memberNumber,
      clubNumber: user.clubNumber,
      clubName: user.clubName,
      district: user.district,
      division: user.division,
      area: user.area,
      officerRole: user.officerRole,
      // The completion counts for each role held at the time (src/lib/officer-roles.ts).
      additionalOfficerRoles: user.additionalOfficerRoles,
    },
  });
}

/**
 * Marks a course complete and records the completion, once. Two requests finishing the same
 * course at the same moment can both get here; only the one whose update finds completedAt still
 * empty records a completion. Returns whether this call completed it, and then emails the learner
 * their certificate (after the transaction; a failed email never fails the request).
 */
export async function completeCourse(
  courseProgressId: string,
  userId: string,
  courseId: string,
): Promise<boolean> {
  // Imported here so the pure helpers above can be unit-tested without a database.
  const { prisma } = await import("@/lib/prisma");
  const completedAt = new Date();
  const completion = await prisma.$transaction(async (tx) => {
    const { count } = await tx.courseProgress.updateMany({
      where: { id: courseProgressId, completedAt: null },
      data: { status: CourseProgressStatus.COMPLETED, completedAt },
    });
    if (count === 0) return null;
    return recordCompletion(tx, { userId, courseId, completedAt });
  });
  if (!completion) return false;
  logger.info("Completion recorded", { userId, courseId, completionId: completion.id });
  await scheduleCompletionEmail(completion.id);
  return true;
}

/** Runs the completion email after the response when Next.js can (after()), else in the background. */
async function scheduleCompletionEmail(completionId: string) {
  const task = () =>
    sendCompletionEmail(completionId).catch((error) => {
      logger.error("Completion email failed", { completionId, error });
    });
  try {
    const { after } = await import("next/server");
    after(task);
  } catch {
    // Outside a request (scripts, tests): fire and forget.
    void task();
  }
}

async function sendCompletionEmail(completionId: string) {
  const [{ prisma }, { sendEmail }, { completionEmail }, certificates] = await Promise.all([
    import("@/lib/prisma"),
    import("@/lib/email"),
    import("@/lib/email-templates"),
    import("@/lib/certificates"),
  ]);
  const completion = await prisma.courseCompletion.findUniqueOrThrow({
    where: { id: completionId },
    select: {
      name: true,
      courseTitle: true,
      certificateCode: true,
      user: { select: { email: true } },
    },
  });
  const origin = await certificates
    .getAppOrigin()
    .catch(() => certificates.resolveAppOrigin(process.env.AUTH_URL, null, null));
  const code = completion.certificateCode;
  const message = completionEmail({
    name: completion.name,
    courseTitle: completion.courseTitle,
    certificateCode: code,
    certificateUrl: `${origin}/certificates/${code}`,
    verifyUrl: certificates.certificateVerifyUrl(origin, code),
  });
  await sendEmail({ to: completion.user.email, ...message });
}
