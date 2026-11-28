import { describe, expect, test } from "bun:test";

import { applySessionUser, needsSessionRecheck, SESSION_RECHECK_MS } from "@/lib/session-check";

const now = 1_800_000_000_000;

describe("needsSessionRecheck", () => {
  test("a signed-in token never checked, or checked over a minute ago", () => {
    expect(needsSessionRecheck({ id: "u1" }, now)).toBe(true);
    expect(needsSessionRecheck({ id: "u1", checkedAt: now - SESSION_RECHECK_MS }, now)).toBe(true);
    expect(needsSessionRecheck({ id: "u1", checkedAt: now - 5_000 }, now)).toBe(false);
  });

  test("a check time in the future (a clock change) checks again", () => {
    expect(needsSessionRecheck({ id: "u1", checkedAt: now + 60_000 }, now)).toBe(true);
  });

  test("no user id: nothing to check", () => {
    expect(needsSessionRecheck({}, now)).toBe(false);
    expect(needsSessionRecheck({ id: "" }, now)).toBe(false);
  });
});

describe("applySessionUser", () => {
  test("a deleted account ends the session", () => {
    expect(applySessionUser({ id: "u1", role: "ADMIN" }, null, now)).toBeNull();
  });

  test("an existing account refreshes the role, member number and name", () => {
    const token: Record<string, unknown> = {
      id: "u1",
      role: "ADMIN",
      memberNumber: "PN-1",
      name: "Old",
      email: "a@example.test",
    };
    expect(
      applySessionUser(token, { role: "LEARNER", memberNumber: "PN-2", name: "New Name" }, now),
    ).toEqual({
      id: "u1",
      role: "LEARNER",
      memberNumber: "PN-2",
      name: "New Name",
      email: "a@example.test",
      checkedAt: now,
    });
  });
});
