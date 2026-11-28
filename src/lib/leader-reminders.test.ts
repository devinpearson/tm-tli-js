import { describe, expect, test } from "bun:test";

import {
  buildLeaderReminderEmail,
  LEADER_REMINDER_INTERVAL_DAYS,
  leaderReminderSummary,
  needsLeaderReminder,
  planLeaderReminders,
} from "@/lib/leader-reminders";
import type { LeaderTrackRow, LeaderTrackStatus } from "@/lib/leader-track";

function row(userId: string, status: LeaderTrackStatus): LeaderTrackRow {
  return {
    userId,
    name: `${userId} Person`,
    email: `${userId}@example.test`,
    memberNumber: userId,
    district: "74",
    division: "D",
    area: "01",
    roles: [
      {
        role: "Area Director",
        status,
        courses: [
          { id: "a", title: "Area Director basics", done: status === "in_progress" },
          { id: "b", title: "Running area council", done: false },
        ],
      },
    ],
    scopeLabels: [],
    scopes: [],
    status,
    coursesDone: status === "in_progress" ? 1 : 0,
    coursesTotal: 2,
  };
}

const now = new Date("2026-11-28T10:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

describe("planLeaderReminders", () => {
  test("only leaders not yet trained, less recent reminders and opted-out", () => {
    const rows = [
      row("trained", "trained"),
      row("none", "no_courses"),
      row("fresh", "not_started"),
      row("started", "in_progress"),
      row("recent", "not_started"),
      row("old", "not_started"),
      row("off", "in_progress"),
    ];
    const plan = planLeaderReminders({
      rows,
      lastReminded: new Map([
        ["recent", daysAgo(1)],
        ["old", daysAgo(LEADER_REMINDER_INTERVAL_DAYS + 0.1)],
      ]),
      optedOut: new Set(["off"]),
      now,
    });
    expect(plan.recipients.map((r) => r.userId)).toEqual(["fresh", "started", "old"]);
    expect(plan.recentlyReminded.map((r) => r.userId)).toEqual(["recent"]);
    expect(plan.optedOut.map((r) => r.userId)).toEqual(["off"]);
  });

  test("needsLeaderReminder", () => {
    expect(needsLeaderReminder({ status: "not_started" })).toBe(true);
    expect(needsLeaderReminder({ status: "in_progress" })).toBe(true);
    expect(needsLeaderReminder({ status: "trained" })).toBe(false);
    expect(needsLeaderReminder({ status: "no_courses" })).toBe(false);
  });
});

describe("buildLeaderReminderEmail", () => {
  test("lists the courses still to finish and the target", () => {
    const email = buildLeaderReminderEmail({
      row: row("thabo", "in_progress"),
      senderName: "Lerato Admin",
      origin: "https://tli.example.test/",
      unsubscribeUrl: "https://tli.example.test/unsubscribe?t=x",
      target: 85,
    });
    expect(email.subject).toBe("One course left in your Area Director training");
    expect(email.text).toContain("Hi thabo,");
    expect(email.text).toContain("85%");
    expect(email.text).toContain("- Running area council");
    expect(email.text).not.toContain("- Area Director basics");
    expect(email.text).toContain("Go to your training: https://tli.example.test/dashboard");
    expect(email.text).toContain("Lerato Admin sent this reminder");
    expect(email.html).toContain("Running area council");
  });

  test("not started: every course", () => {
    const email = buildLeaderReminderEmail({
      row: row("zanele", "not_started"),
      senderName: "Lerato",
      origin: "https://tli.example.test",
      unsubscribeUrl: "https://tli.example.test/u",
      target: 85,
    });
    expect(email.subject).toBe("2 courses left in your Area Director training");
    expect(email.text).toContain("is waiting for you");
  });
});

test("leaderReminderSummary", () => {
  expect(leaderReminderSummary({ sent: 1, failed: 0, recentlyReminded: 0, optedOut: 0 })).toBe(
    "Reminded 1 district leader to finish their leader training.",
  );
  expect(leaderReminderSummary({ sent: 3, failed: 1, recentlyReminded: 2, optedOut: 1 })).toBe(
    "Reminded 3 district leaders to finish their leader training. 1 failed, 2 skipped (reminded recently), 1 skipped (reminders off).",
  );
});
