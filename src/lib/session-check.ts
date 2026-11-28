/**
 * Keeping a signed-in session honest (backlog 8.5). Sessions are JWTs, so deleting an account
 * (by its owner, or a duplicate removed by a merge) didn't end its sessions: they worked until
 * they expired. The jwt callback in src/lib/auth.ts now looks the user up again at most once
 * every SESSION_RECHECK_MS and ends the session when the account is gone; the same lookup keeps
 * the role, member number and name in the token up to date (an admin demoted or promoted is
 * seen within a minute, not at the next sign-in).
 *
 * The proxy (src/proxy.ts) runs this callback on every request it matches, so it can clear the
 * session cookie; a page can't, which is why the check isn't left to pages.
 */

/** How often a session's user is looked up again. */
export const SESSION_RECHECK_MS = 60 * 1000;

export type SessionToken = {
  id?: unknown;
  role?: unknown;
  memberNumber?: unknown;
  name?: unknown;
  /** When the user was last looked up (ms since the epoch). */
  checkedAt?: unknown;
  [key: string]: unknown;
};

export type SessionUser = { role: "LEARNER" | "ADMIN"; memberNumber: string; name: string };

/** Whether to look the user up again now: never checked, or checked too long ago. */
export function needsSessionRecheck(token: SessionToken, now: number): boolean {
  if (typeof token.id !== "string" || !token.id) return false;
  const checkedAt = typeof token.checkedAt === "number" ? token.checkedAt : 0;
  return now - checkedAt >= SESSION_RECHECK_MS || now < checkedAt;
}

/**
 * The token after a lookup: null (end the session) when the account no longer exists, else the
 * token with the user's current role, member number and name and the time of the check.
 */
export function applySessionUser<T extends SessionToken>(
  token: T,
  user: SessionUser | null,
  now: number,
): T | null {
  if (!user) return null;
  return {
    ...token,
    role: user.role,
    memberNumber: user.memberNumber,
    name: user.name,
    checkedAt: now,
  };
}
