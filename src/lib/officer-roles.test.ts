import { describe, expect, test } from "bun:test";

import {
  additionalRoleChoices,
  formatOfficerRoles,
  holdsRole,
  MAX_ADDITIONAL_OFFICER_ROLES,
  officerRolesOf,
  validateAdditionalOfficerRoles,
} from "@/lib/officer-roles";

describe("officerRolesOf", () => {
  test("main role first, then additional, each once", () => {
    expect(
      officerRolesOf({
        officerRole: "Club Secretary",
        additionalOfficerRoles: ["Club Treasurer", " club secretary ", "", "Club Treasurer"],
      }),
    ).toEqual(["Club Secretary", "Club Treasurer"]);
  });

  test("works without additional roles or a holder", () => {
    expect(officerRolesOf({ officerRole: "Club President" })).toEqual(["Club President"]);
    expect(officerRolesOf({ officerRole: null, additionalOfficerRoles: null })).toEqual([]);
    expect(officerRolesOf(null)).toEqual([]);
  });
});

describe("formatOfficerRoles", () => {
  test("joins roles with +", () => {
    expect(
      formatOfficerRoles({
        officerRole: "Club Secretary",
        additionalOfficerRoles: ["Club Treasurer"],
      }),
    ).toBe("Club Secretary + Club Treasurer");
    expect(formatOfficerRoles({ officerRole: null })).toBe("");
  });
});

describe("holdsRole", () => {
  test("matches main and additional roles, case-insensitively", () => {
    const holder = { officerRole: "Club Secretary", additionalOfficerRoles: ["Club Treasurer"] };
    expect(holdsRole(holder, "club treasurer")).toBe(true);
    expect(holdsRole(holder, "Club Secretary")).toBe(true);
    expect(holdsRole(holder, "Club President")).toBe(false);
  });
});

describe("additionalRoleChoices", () => {
  test("leaves out the main role and Other", () => {
    const choices = additionalRoleChoices("Club President");
    expect(choices).not.toContain("Club President");
    expect(choices).not.toContain("Other");
    expect(choices).toContain("Club Treasurer");
    expect(choices).toContain("Area Director");
  });
});

describe("validateAdditionalOfficerRoles", () => {
  test("keeps known roles in role order, drops the main role and repeats", () => {
    expect(
      validateAdditionalOfficerRoles("Club Secretary", [
        "Sergeant at Arms",
        "Club Treasurer",
        "Club Secretary",
        "Club Treasurer",
      ]),
    ).toEqual({ ok: true, value: ["Club Treasurer", "Sergeant at Arms"] });
  });

  test("refuses unknown roles and Other", () => {
    expect(validateAdditionalOfficerRoles("Club Secretary", ["Toastmaster of the Day"]).ok).toBe(
      false,
    );
    expect(validateAdditionalOfficerRoles("Club Secretary", ["Other"]).ok).toBe(false);
    expect(validateAdditionalOfficerRoles("Club Secretary", [42]).ok).toBe(false);
  });

  test("refuses additional roles without a main role", () => {
    expect(validateAdditionalOfficerRoles("", ["Club Treasurer"]).ok).toBe(false);
    expect(validateAdditionalOfficerRoles(null, [])).toEqual({ ok: true, value: [] });
  });

  test("refuses more than the maximum", () => {
    const many = [
      "Club President",
      "Club Treasurer",
      "Sergeant at Arms",
      "Vice President Education",
    ];
    expect(many.length).toBeGreaterThan(MAX_ADDITIONAL_OFFICER_ROLES);
    expect(validateAdditionalOfficerRoles("Club Secretary", many).ok).toBe(false);
  });
});
