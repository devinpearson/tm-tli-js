import { describe, expect, test } from "bun:test";

import {
  type CheckedUser,
  findLikelyDuplicates,
  findSharedOffices,
  flaggedUserIds,
  memberNumberKey,
  mergeHref,
  nameWords,
  similarNames,
} from "@/lib/user-checks";

let created = 0;
function user(overrides: Partial<CheckedUser> & { id: string; name: string }): CheckedUser {
  created += 1;
  return {
    email: `${overrides.id}@example.test`,
    memberNumber: `PN-${String(created).padStart(8, "0")}${overrides.id}`,
    clubNumber: "1234",
    clubName: "Durban North",
    officerRole: null,
    additionalOfficerRoles: [],
    createdAt: new Date(Date.UTC(2026, 0, created)),
    role: "LEARNER",
    ...overrides,
  };
}

describe("memberNumberKey", () => {
  test("ignores formatting, the PN prefix and leading zeros", () => {
    expect(memberNumberKey("PN-01234567")).toBe("1234567");
    expect(memberNumberKey("pn 1234567")).toBe("1234567");
    expect(memberNumberKey("01234567")).toBe("1234567");
    expect(memberNumberKey("1234-567")).toBe("1234567");
    expect(memberNumberKey("PN-00000000")).toBe("0");
  });
});

describe("similarNames", () => {
  test("initial or prefix surnames", () => {
    expect(similarNames("Zola Khumalo", "Zola K")).toBe(true);
    expect(similarNames("Zola Khumalo", "Zola K.")).toBe(true);
    expect(similarNames("Sipho Ndlovu", "sipho  NDLOVU")).toBe(true);
  });

  test("a typo", () => {
    expect(similarNames("Nomsa Dlamini", "Nomsa Dlamni")).toBe(true);
    expect(similarNames("Thandiwe Zulu", "Thandiw Zulu")).toBe(true);
  });

  test("accents and middle names", () => {
    expect(similarNames("José Mbeki", "Jose Mbeki")).toBe(true);
    expect(similarNames("Ayanda Grace Mokoena", "Ayanda Mokoena")).toBe(true);
  });

  test("different people", () => {
    expect(similarNames("Zola Khumalo", "Zanele Khumalo")).toBe(false);
    expect(similarNames("Zola Khumalo", "Zola Mthembu")).toBe(false);
    expect(similarNames("Zola", "Zola Khumalo")).toBe(false);
    expect(similarNames("", "Zola")).toBe(false);
  });

  test("nameWords", () => {
    expect(nameWords("  O'Brien-Smith,  Anne ")).toEqual(["obriensmith", "anne"]);
  });
});

describe("findLikelyDuplicates", () => {
  test("same club and role, similar names: the older account is kept", () => {
    const zola = user({ id: "zola", name: "Zola Khumalo", officerRole: "Club President" });
    const zolaK = user({ id: "zolak", name: "Zola K", officerRole: "Club President" });
    const other = user({ id: "zanele", name: "Zanele Khumalo", officerRole: "Club Secretary" });
    const pairs = findLikelyDuplicates([zolaK, other, zola]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].keep.id).toBe("zola");
    expect(pairs[0].duplicate.id).toBe("zolak");
    expect(pairs[0].reasons).toEqual(["same_role"]);
    expect(mergeHref(pairs[0])).toBe("/admin/users/zola?mergeWith=zolak#merge");
  });

  test("member numbers that differ only in formatting, even in different clubs", () => {
    const a = user({ id: "a", name: "Lindiwe Ngcobo", memberNumber: "PN-01234567" });
    const b = user({
      id: "b",
      name: "L Ngcobo",
      memberNumber: "1234567",
      clubNumber: "999",
    });
    const pairs = findLikelyDuplicates([a, b]);
    expect(pairs.map((pair) => pair.reasons)).toEqual([["member_number"]]);
  });

  test("reasons combine; similar names without a shared role", () => {
    const a = user({ id: "a", name: "Sipho Ndlovu", memberNumber: "PN-7654321" });
    const b = user({ id: "b", name: "Sipho N", memberNumber: "07654321" });
    expect(findLikelyDuplicates([a, b])[0].reasons).toEqual(["member_number", "similar_name"]);
  });

  test("an admin account is the one kept; two admins aren't paired", () => {
    const learner = user({ id: "learner", name: "Lerato Mokoena" });
    const admin = user({ id: "admin", name: "Lerato M", role: "ADMIN" });
    expect(findLikelyDuplicates([learner, admin])[0].keep.id).toBe("admin");
    const admin2 = user({ id: "admin2", name: "Lerato Mokoena", role: "ADMIN" });
    expect(findLikelyDuplicates([admin, admin2])).toEqual([]);
  });

  test("clubs compare without leading zeros; no club, no name match", () => {
    const a = user({ id: "a", name: "Thabo Nkosi", clubNumber: "00001234" });
    const b = user({ id: "b", name: "Thabo N", clubNumber: "1234" });
    const c = user({ id: "c", name: "Thabo N", clubNumber: null });
    expect(findLikelyDuplicates([a, b, c]).map((p) => [p.keep.id, p.duplicate.id])).toEqual([
      ["a", "b"],
    ]);
  });
});

describe("findSharedOffices", () => {
  test("two people in one office, main or additional role", () => {
    const old = user({ id: "old", name: "Ann Old", officerRole: "Club Treasurer" });
    const newer = user({
      id: "new",
      name: "Ben New",
      officerRole: "Club Secretary",
      additionalOfficerRoles: ["Club Treasurer"],
    });
    const elsewhere = user({
      id: "x",
      name: "Cara",
      officerRole: "Club Treasurer",
      clubNumber: "555",
    });
    const offices = findSharedOffices([newer, elsewhere, old]);
    expect(offices).toHaveLength(1);
    expect(offices[0]).toMatchObject({
      clubNumber: "1234",
      clubName: "Durban North",
      role: "Club Treasurer",
    });
    expect(offices[0].holders.map((holder) => holder.id)).toEqual(["old", "new"]);
  });

  test("flaggedUserIds", () => {
    const a = user({ id: "a", name: "Zola Khumalo", officerRole: "Club President" });
    const b = user({ id: "b", name: "Zola K", officerRole: "Club President" });
    const flagged = flaggedUserIds({
      duplicates: findLikelyDuplicates([a, b]),
      sharedOffices: findSharedOffices([a, b]),
    });
    expect([...flagged.duplicate].sort()).toEqual(["a", "b"]);
    expect([...flagged.sharedOffice].sort()).toEqual(["a", "b"]);
  });
});
