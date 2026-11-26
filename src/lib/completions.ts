import { randomInt } from "node:crypto";
import { CourseProgressStatus, type Prisma } from "@prisma/client";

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
    },
  });
}

/**
 * Marks a course complete and records the completion, once. Two requests finishing the same
 * course at the same moment can both get here; only the one whose update finds completedAt still
 * empty records a completion. Returns whether this call completed it.
 */
export async function completeCourse(
  courseProgressId: string,
  userId: string,
  courseId: string,
): Promise<boolean> {
  // Imported here so the pure helpers above can be unit-tested without a database.
  const { prisma } = await import("@/lib/prisma");
  const completedAt = new Date();
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.courseProgress.updateMany({
      where: { id: courseProgressId, completedAt: null },
      data: { status: CourseProgressStatus.COMPLETED, completedAt },
    });
    if (count === 0) return false;
    await recordCompletion(tx, { userId, courseId, completedAt });
    return true;
  });
}
