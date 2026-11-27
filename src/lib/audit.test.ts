import { describe, expect, test } from "bun:test";

import {
  AUDIT_ACTIONS,
  auditActionLabel,
  auditEntryData,
  leaderScopeSummary,
  personLabel,
  progressResetSummary,
  roleChangeSummary,
} from "./audit";

const learner = { name: "Ana Pillay", email: "ana@example.test" };

describe("audit summaries", () => {
  test("personLabel is name and email, or the email alone", () => {
    expect(personLabel(learner)).toBe("Ana Pillay <ana@example.test>");
    expect(personLabel({ name: "  ", email: "x@example.test" })).toBe("x@example.test");
    expect(personLabel({ name: null, email: "x@example.test" })).toBe("x@example.test");
  });

  test("progress reset says whose, which course and what it was", () => {
    expect(
      progressResetSummary({
        learner,
        courseTitle: "Club Officer Essentials",
        status: "IN_PROGRESS",
        percent: 40,
      }),
    ).toBe(
      `Reset Ana Pillay <ana@example.test>'s progress in "Club Officer Essentials" (was in progress, 40%).`,
    );
  });

  test("progress reset mentions completions that are kept", () => {
    expect(
      progressResetSummary({
        learner,
        courseTitle: "Treasurer",
        status: "COMPLETED",
        timesCompleted: 2,
      }),
    ).toBe(
      `Reset Ana Pillay <ana@example.test>'s progress in "Treasurer" (was completed). 2 earlier completions kept on record.`,
    );
    expect(
      progressResetSummary({ learner, courseTitle: "Treasurer", status: null, timesCompleted: 1 }),
    ).toBe(
      `Reset Ana Pillay <ana@example.test>'s progress in "Treasurer" (nothing to reset). 1 earlier completion kept on record.`,
    );
  });

  test("role change names both roles", () => {
    expect(roleChangeSummary({ user: learner, from: "LEARNER", to: "ADMIN" })).toBe(
      "Changed Ana Pillay <ana@example.test> from Learner to Admin.",
    );
  });

  test("leader scope changes name the person and the scope", () => {
    expect(
      leaderScopeSummary({
        user: learner,
        scopeLabel: "Area D01 Director, District 74",
        granted: true,
      }),
    ).toBe("Gave Ana Pillay <ana@example.test> leader access as Area D01 Director, District 74.");
    expect(
      leaderScopeSummary({ user: learner, scopeLabel: "Division D Director", granted: false }),
    ).toBe("Removed Ana Pillay <ana@example.test>'s leader access as Division D Director.");
    expect(auditActionLabel(AUDIT_ACTIONS.leaderScopeGrant)).toBe("Leader access granted");
  });

  test("action labels", () => {
    expect(auditActionLabel(AUDIT_ACTIONS.progressReset)).toBe("Progress reset");
    expect(auditActionLabel(AUDIT_ACTIONS.userRole)).toBe("Role change");
    expect(auditActionLabel(AUDIT_ACTIONS.uploadCreate)).toBe("File uploaded");
    expect(auditActionLabel(AUDIT_ACTIONS.uploadDelete)).toBe("Upload deleted");
    expect(auditActionLabel(AUDIT_ACTIONS.accountDelete)).toBe("Account deleted");
    expect(auditActionLabel("something.else")).toBe("something.else");
  });
});

describe("auditEntryData", () => {
  test("stores the actor's id and name at the time", () => {
    expect(
      auditEntryData({
        actor: { id: "a1", name: "Admin Person", email: "admin@example.test" },
        action: AUDIT_ACTIONS.progressReset,
        targetUserId: "u1",
        courseId: "c1",
        summary: "Reset.",
      }),
    ).toEqual({
      actorId: "a1",
      actorName: "Admin Person <admin@example.test>",
      action: "progress.reset",
      targetUserId: "u1",
      courseId: "c1",
      summary: "Reset.",
    });
  });

  test("target and course are optional", () => {
    expect(
      auditEntryData({
        actor: { id: "a1", name: null, email: "admin@example.test" },
        action: AUDIT_ACTIONS.userRole,
        summary: "Changed.",
      }),
    ).toMatchObject({ actorName: "admin@example.test", targetUserId: null, courseId: null });
  });
});
