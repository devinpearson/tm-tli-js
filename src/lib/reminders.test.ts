import { describe, expect, test } from "bun:test";
import { CourseProgressStatus } from "@prisma/client";

import {
  buildReminderEmail,
  checkCronAuthorization,
  dueProgressWhere,
  isDueForReminder,
  reminderCutoffs,
} from "./reminders";

const now = new Date("2026-11-26T08:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

function progress(overrides: Partial<Parameters<typeof isDueForReminder>[0]> = {}) {
  return {
    status: CourseProgressStatus.IN_PROGRESS,
    completedAt: null,
    updatedAt: daysAgo(8),
    lastReminderAt: null,
    course: { published: true },
    ...overrides,
  };
}

describe("reminder rules", () => {
  test("cutoffs are 7 days of inactivity and 14 days between reminders", () => {
    expect(reminderCutoffs(now)).toEqual({
      inactiveBefore: daysAgo(7),
      remindedBefore: daysAgo(14),
    });
  });

  test("an in-progress course untouched for over a week, never reminded, is due", () => {
    expect(isDueForReminder(progress(), now)).toBe(true);
  });

  test("recent activity, completion, unpublished courses and other statuses are not due", () => {
    expect(isDueForReminder(progress({ updatedAt: daysAgo(6) }), now)).toBe(false);
    expect(isDueForReminder(progress({ updatedAt: daysAgo(7) }), now)).toBe(false);
    expect(isDueForReminder(progress({ completedAt: daysAgo(1) }), now)).toBe(false);
    expect(isDueForReminder(progress({ course: { published: false } }), now)).toBe(false);
    expect(isDueForReminder(progress({ status: CourseProgressStatus.NOT_STARTED }), now)).toBe(
      false,
    );
    expect(isDueForReminder(progress({ status: CourseProgressStatus.COMPLETED }), now)).toBe(false);
  });

  test("a course is reminded about at most once every 14 days", () => {
    expect(isDueForReminder(progress({ lastReminderAt: daysAgo(13) }), now)).toBe(false);
    expect(isDueForReminder(progress({ lastReminderAt: daysAgo(14) }), now)).toBe(false);
    expect(isDueForReminder(progress({ lastReminderAt: daysAgo(15) }), now)).toBe(true);
  });

  test("the database filter states the same rules", () => {
    expect(dueProgressWhere(now)).toEqual({
      status: CourseProgressStatus.IN_PROGRESS,
      completedAt: null,
      updatedAt: { lt: daysAgo(7) },
      OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: daysAgo(14) } }],
      course: { published: true },
    });
  });
});

describe("buildReminderEmail", () => {
  const base = {
    name: "Thandi",
    origin: "https://tli.example/",
    unsubscribeUrl: "https://tli.example/unsubscribe?token=u1.sig",
  };

  test("one course: a Continue button to that course", () => {
    const message = buildReminderEmail({
      ...base,
      courses: [{ title: "Club Officer Essentials", slug: "club-officer-essentials" }],
    });
    expect(message.subject).toBe("Pick up where you left off: Club Officer Essentials");
    expect(message.text).toContain("Continue: https://tli.example/courses/club-officer-essentials");
    expect(message.html).toContain('href="https://tli.example/courses/club-officer-essentials"');
  });

  test("several courses: each listed with its own Continue link", () => {
    const message = buildReminderEmail({
      ...base,
      courses: [
        { title: "President <Basics>", slug: "president" },
        { title: "Treasurer", slug: "treasurer" },
      ],
    });
    expect(message.subject).toBe("You have 2 unfinished courses on TLI Training");
    for (const slug of ["president", "treasurer"]) {
      expect(message.text).toContain(`https://tli.example/courses/${slug}`);
      expect(message.html).toContain(`href="https://tli.example/courses/${slug}"`);
    }
    expect(message.html).toContain("President &lt;Basics&gt;");
  });

  test("always carries the unsubscribe link and explains why it was sent", () => {
    const message = buildReminderEmail({ ...base, courses: [{ title: "T", slug: "t" }] });
    for (const part of [message.text, message.html]) {
      expect(part).toContain("unsubscribe?token=u1.sig");
      expect(part).toContain("reminder emails are on for your account");
    }
  });
});

describe("checkCronAuthorization", () => {
  test("disabled without a secret, whatever is sent", () => {
    expect(checkCronAuthorization("Bearer anything", undefined)).toBe("disabled");
    expect(checkCronAuthorization(null, "")).toBe("disabled");
  });

  test("needs the exact bearer secret", () => {
    expect(checkCronAuthorization("Bearer s3cret", "s3cret")).toBe("ok");
    expect(checkCronAuthorization("Bearer s3cre", "s3cret")).toBe("unauthorized");
    expect(checkCronAuthorization("Bearer s3cretX", "s3cret")).toBe("unauthorized");
    expect(checkCronAuthorization("s3cret", "s3cret")).toBe("unauthorized");
    expect(checkCronAuthorization("Bearer ", "s3cret")).toBe("unauthorized");
    expect(checkCronAuthorization(null, "s3cret")).toBe("unauthorized");
  });
});
