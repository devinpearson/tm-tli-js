import { describe, expect, test } from "bun:test";
import type { Session } from "next-auth";

import {
  demotionBlock,
  isAdminEmail,
  parseAdminEmails,
  type Role,
  requireAdmin,
  roleChangeBlock,
} from "./admin";

function sessionFor(role: Role, id = "u1"): Session {
  return { user: { id, role, memberNumber: "123" }, expires: "" } as Session;
}

const roleIs = (role: Role | null) => async () => (role ? { role } : null);

describe("requireAdmin", () => {
  test("lets an admin through", async () => {
    expect(await requireAdmin(sessionFor("ADMIN"), roleIs("ADMIN"))).toEqual({ id: "u1" });
  });

  test("refuses a demoted admin whose session still says ADMIN", async () => {
    expect(await requireAdmin(sessionFor("ADMIN"), roleIs("LEARNER"))).toBeNull();
  });

  test("refuses an admin whose account was deleted", async () => {
    expect(await requireAdmin(sessionFor("ADMIN"), roleIs(null))).toBeNull();
  });

  test("goes by the database, not the session, for a newly promoted admin", async () => {
    expect(await requireAdmin(sessionFor("LEARNER"), roleIs("ADMIN"))).toEqual({ id: "u1" });
  });

  test("refuses signed-out requests without asking the database", async () => {
    let asked = false;
    const lookup = async () => {
      asked = true;
      return { role: "ADMIN" as Role };
    };
    expect(await requireAdmin(null, lookup)).toBeNull();
    expect(await requireAdmin({ expires: "" } as Session, lookup)).toBeNull();
    expect(asked).toBe(false);
  });

  test("looks up the signed-in user", async () => {
    const asked: string[] = [];
    await requireAdmin(sessionFor("ADMIN", "u42"), async (id) => {
      asked.push(id);
      return { role: "ADMIN" };
    });
    expect(asked).toEqual(["u42"]);
  });
});

describe("ADMIN_EMAILS", () => {
  test("is a comma-separated list, trimmed and lower-cased", () => {
    expect(parseAdminEmails(" Ann@Example.com, bob@example.com ,,")).toEqual([
      "ann@example.com",
      "bob@example.com",
    ]);
    expect(parseAdminEmails("")).toEqual([]);
  });

  test("matches emails whatever their case", () => {
    const listed = parseAdminEmails("ann@example.com");
    expect(isAdminEmail("Ann@Example.com", listed)).toBe(true);
    expect(isAdminEmail("bob@example.com", listed)).toBe(false);
    expect(isAdminEmail("ann@example.com", [])).toBe(false);
  });
});

describe("demotionBlock", () => {
  test("an admin can be demoted when another admin remains", () => {
    expect(demotionBlock({ role: "ADMIN", listedInAdminEmails: false, adminCount: 2 })).toBeNull();
  });

  test("the last admin can't be demoted", () => {
    expect(demotionBlock({ role: "ADMIN", listedInAdminEmails: false, adminCount: 1 })).toBe(
      "LAST_ADMIN",
    );
  });

  test("an admin listed in ADMIN_EMAILS can't be demoted, however many admins there are", () => {
    expect(demotionBlock({ role: "ADMIN", listedInAdminEmails: true, adminCount: 5 })).toBe(
      "ADMIN_EMAILS",
    );
    expect(demotionBlock({ role: "ADMIN", listedInAdminEmails: true, adminCount: 1 })).toBe(
      "ADMIN_EMAILS",
    );
  });

  test("learners have nothing to block", () => {
    expect(demotionBlock({ role: "LEARNER", listedInAdminEmails: true, adminCount: 0 })).toBeNull();
  });
});

describe("roleChangeBlock", () => {
  const lastAdmin = { role: "ADMIN" as Role, listedInAdminEmails: false, adminCount: 1 };

  test("only a change to learner can be blocked", () => {
    expect(roleChangeBlock(lastAdmin, "LEARNER")).toBe("LAST_ADMIN");
    expect(roleChangeBlock(lastAdmin, "ADMIN")).toBeNull();
  });

  test("promoting a learner is always allowed", () => {
    const learner = { role: "LEARNER" as Role, listedInAdminEmails: false, adminCount: 1 };
    expect(roleChangeBlock(learner, "ADMIN")).toBeNull();
  });
});
