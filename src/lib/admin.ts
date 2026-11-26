import type { Session } from "next-auth";

export type Role = "LEARNER" | "ADMIN";

/** The emails in `ADMIN_EMAILS` (comma-separated), lower-cased. */
export function parseAdminEmails(value: string | undefined = process.env.ADMIN_EMAILS): string[] {
  return (value ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

/** True when the email is promoted to admin by `ADMIN_EMAILS` at every sign-in. */
export function isAdminEmail(email: string, adminEmails: string[] = parseAdminEmails()): boolean {
  return adminEmails.includes(email.trim().toLowerCase());
}

export type DemotionBlock = "ADMIN_EMAILS" | "LAST_ADMIN";

/**
 * Why an admin can't be made a learner, or null when they can.
 *
 * - `ADMIN_EMAILS`: the address is listed in the environment, so the next sign-in would promote
 *   it again. Remove it there first.
 * - `LAST_ADMIN`: nobody would be left to manage courses or promote someone else.
 */
export function demotionBlock(user: {
  role: Role;
  listedInAdminEmails: boolean;
  /** How many users have the ADMIN role right now, this one included. */
  adminCount: number;
}): DemotionBlock | null {
  if (user.role !== "ADMIN") return null;
  if (user.listedInAdminEmails) return "ADMIN_EMAILS";
  if (user.adminCount <= 1) return "LAST_ADMIN";
  return null;
}

export const DEMOTION_BLOCK_MESSAGES: Record<DemotionBlock, string> = {
  ADMIN_EMAILS:
    "This email is listed in ADMIN_EMAILS, so it would become an admin again at the next sign-in. Remove it from ADMIN_EMAILS first.",
  LAST_ADMIN: "This is the only admin. Make someone else an admin before changing this one.",
};

/** Whether a role change is refused, given the user's current state. */
export function roleChangeBlock(
  user: Parameters<typeof demotionBlock>[0],
  newRole: Role,
): DemotionBlock | null {
  return newRole === "LEARNER" ? demotionBlock(user) : null;
}

type RoleLookup = (userId: string) => Promise<{ role: Role } | null>;

async function readRoleFromDatabase(userId: string) {
  // Imported here so the rules above can be unit-tested without a database connection.
  const { prisma } = await import("@/lib/prisma");
  return prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
}

/**
 * The one admin check for admin pages and `/api/admin/*`. Returns the admin's user id, or null.
 *
 * The role in the session comes from the JWT, which is only refreshed at sign-in, so it can be
 * out of date. This reads the role from the database on every call, so demoting (or deleting) an
 * admin takes effect on their next request. The proxy's JWT check stays as a cheap first gate.
 */
export async function requireAdmin(
  session: Session | null,
  lookupRole: RoleLookup = readRoleFromDatabase,
): Promise<{ id: string } | null> {
  const userId = session?.user?.id;
  if (!userId) return null;

  const user = await lookupRole(userId);
  return user?.role === "ADMIN" ? { id: userId } : null;
}
