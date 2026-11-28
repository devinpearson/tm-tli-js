/**
 * Tidying users before a round closes (backlog 7.8): accounts that are probably one person
 * registered twice, and clubs where two people hold the same office (usually one of them is
 * left over from before the elections). Both only flag; an admin decides, merges or fixes the
 * role from the person's page.
 *
 * Likely duplicates, any of:
 * - member numbers that are the same once formatting is ignored ("PN-01234567" and "1234567");
 * - the same club, a club officer role in common and similar names;
 * - the same club and very similar names ("Zola Khumalo" and "Zola K", "Sipho Ndlovu" and
 *   "Sipho  ndlovu").
 * Names are compared on their words: the same first name, and surnames equal, one an initial or
 * prefix of the other, or one typo apart.
 *
 * Pure apart from loadUserChecks at the bottom.
 */

import { canonicalClubNumber } from "@/lib/clubs";
import { type ClubOfficerRole, clubOfficerRoles } from "@/lib/training-rounds";

export type CheckedUser = {
  id: string;
  name: string;
  email: string;
  memberNumber: string;
  clubNumber: string | null;
  clubName: string | null;
  officerRole: string | null;
  additionalOfficerRoles: string[];
  createdAt: Date;
  role?: "LEARNER" | "ADMIN";
};

export type DuplicateReason = "member_number" | "same_role" | "similar_name";

export const DUPLICATE_REASON_LABELS: Record<DuplicateReason, string> = {
  member_number: "Same member number, written differently",
  same_role: "Same club and role, similar names",
  similar_name: "Same club, very similar names",
};

export type LikelyDuplicate = {
  /** The account to keep by default: the older one (an admin account is always kept). */
  keep: CheckedUser;
  duplicate: CheckedUser;
  reasons: DuplicateReason[];
};

export type SharedOffice = {
  clubNumber: string;
  clubName: string | null;
  role: ClubOfficerRole;
  holders: CheckedUser[];
};

/** "113" for "00000113": clubs compare without leading zeros. */
function clubKey(value: string | null | undefined): string {
  return canonicalClubNumber(value) ?? value?.trim() ?? "";
}

/** A member number without formatting: letters and digits only, no "PN" prefix or leading zeros. */
export function memberNumberKey(value: string): string {
  const plain = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return plain.replace(/^PN/, "").replace(/^0+(?=.)/, "");
}

/** Lower case, accents and punctuation removed, split into words. */
export function nameWords(name: string): string[] {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .replace(/['-]/g, "")
    .split(/\s+/)
    .filter(Boolean);
}

/** Edit distance, stopping early once it's over `max`. */
function withinEdits(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      best = Math.min(best, current[j]);
    }
    if (best > max) return false;
    previous = current;
  }
  return previous[b.length] <= max;
}

function similarWord(a: string, b: string): boolean {
  if (a === b) return true;
  // "K" for "Khumalo", "Mo" for "Mohammed".
  if (a.startsWith(b) || b.startsWith(a)) return Math.min(a.length, b.length) >= 1;
  return Math.min(a.length, b.length) >= 4 && withinEdits(a, b, 1);
}

/**
 * Names that could be the same person: same first word (or one typo apart), and the last words
 * similar (equal, an initial or prefix, or one typo apart). A single-word name matches only the
 * same word.
 */
export function similarNames(a: string, b: string): boolean {
  const left = nameWords(a);
  const right = nameWords(b);
  if (left.length === 0 || right.length === 0) return false;
  if (left.join(" ") === right.join(" ")) return true;
  const firstSame =
    left[0] === right[0] || (left[0].length >= 4 && withinEdits(left[0], right[0], 1));
  if (!firstSame) return false;
  if (left.length === 1 || right.length === 1) return left.length === right.length;
  return similarWord(left[left.length - 1], right[right.length - 1]);
}

function pairOrder(a: CheckedUser, b: CheckedUser): [CheckedUser, CheckedUser] {
  if (a.role === "ADMIN" && b.role !== "ADMIN") return [a, b];
  if (b.role === "ADMIN" && a.role !== "ADMIN") return [b, a];
  return a.createdAt.getTime() <= b.createdAt.getTime() ? [a, b] : [b, a];
}

/** Every likely-duplicate pair, each once, with why. Two admins are never paired. */
export function findLikelyDuplicates(users: CheckedUser[]): LikelyDuplicate[] {
  const pairs = new Map<string, LikelyDuplicate>();
  const add = (a: CheckedUser, b: CheckedUser, reason: DuplicateReason) => {
    if (a.id === b.id || (a.role === "ADMIN" && b.role === "ADMIN")) return;
    const [keep, duplicate] = pairOrder(a, b);
    const key = `${keep.id}:${duplicate.id}`;
    const pair = pairs.get(key) ?? { keep, duplicate, reasons: [] };
    if (!pair.reasons.includes(reason)) pair.reasons.push(reason);
    pairs.set(key, pair);
  };

  const byNumber = new Map<string, CheckedUser[]>();
  for (const user of users) {
    const key = memberNumberKey(user.memberNumber);
    if (!key) continue;
    byNumber.set(key, [...(byNumber.get(key) ?? []), user]);
  }
  for (const group of byNumber.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) add(group[i], group[j], "member_number");
    }
  }

  const byClub = new Map<string, CheckedUser[]>();
  for (const user of users) {
    const club = clubKey(user.clubNumber);
    if (!club) continue;
    byClub.set(club, [...(byClub.get(club) ?? []), user]);
  }
  for (const group of byClub.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        if (!similarNames(a.name, b.name)) continue;
        const rolesA = clubOfficerRoles(a);
        const shared = clubOfficerRoles(b).some((role) => rolesA.includes(role));
        add(a, b, shared ? "same_role" : "similar_name");
      }
    }
  }

  const order: Record<DuplicateReason, number> = {
    member_number: 0,
    same_role: 1,
    similar_name: 2,
  };
  return [...pairs.values()]
    .map((pair) => ({ ...pair, reasons: pair.reasons.sort((x, y) => order[x] - order[y]) }))
    .sort(
      (a, b) => order[a.reasons[0]] - order[b.reasons[0]] || a.keep.name.localeCompare(b.keep.name),
    );
}

/**
 * Clubs where more than one person holds the same club office, by club and role. People already
 * flagged as likely duplicates of each other still show here: merging them fixes both.
 */
export function findSharedOffices(users: CheckedUser[]): SharedOffice[] {
  const byOffice = new Map<string, SharedOffice>();
  for (const user of users) {
    const club = clubKey(user.clubNumber);
    if (!club) continue;
    for (const role of clubOfficerRoles(user)) {
      const key = `${club}:${role}`;
      const office = byOffice.get(key) ?? {
        clubNumber: club,
        clubName: user.clubName,
        role,
        holders: [],
      };
      office.clubName ??= user.clubName;
      office.holders.push(user);
      byOffice.set(key, office);
    }
  }
  return [...byOffice.values()]
    .filter((office) => office.holders.length > 1)
    .map((office) => ({
      ...office,
      holders: [...office.holders].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    }))
    .sort(
      (a, b) =>
        (a.clubName ?? a.clubNumber).localeCompare(b.clubName ?? b.clubNumber) ||
        a.role.localeCompare(b.role),
    );
}

/** The ids of everyone flagged, for the badge on the users list. */
export function flaggedUserIds(input: {
  duplicates: LikelyDuplicate[];
  sharedOffices: SharedOffice[];
}): { duplicate: Set<string>; sharedOffice: Set<string> } {
  return {
    duplicate: new Set(input.duplicates.flatMap((pair) => [pair.keep.id, pair.duplicate.id])),
    sharedOffice: new Set(
      input.sharedOffices.flatMap((office) => office.holders.map((user) => user.id)),
    ),
  };
}

/** The merge page for a pair: the account to keep, with the duplicate chosen. */
export function mergeHref(pair: Pick<LikelyDuplicate, "keep" | "duplicate">): string {
  const params = new URLSearchParams({ mergeWith: pair.duplicate.id });
  return `/admin/users/${encodeURIComponent(pair.keep.id)}?${params}#merge`;
}

// --- Loading ---------------------------------------------------------------------------------

/** Both checks over every user (a district's few thousand at most: grouped, not all pairs). */
export async function loadUserChecks() {
  const { prisma } = await import("@/lib/prisma");
  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      memberNumber: true,
      clubNumber: true,
      clubName: true,
      officerRole: true,
      additionalOfficerRoles: true,
      createdAt: true,
      role: true,
    },
  });
  const duplicates = findLikelyDuplicates(users);
  const sharedOffices = findSharedOffices(users);
  return { duplicates, sharedOffices, flagged: flaggedUserIds({ duplicates, sharedOffices }) };
}
