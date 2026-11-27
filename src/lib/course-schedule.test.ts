import { describe, expect, test } from "bun:test";

import {
  formatScheduleTime,
  instantToZonedLocal,
  type ScheduledCourse,
  scheduledChangeSummary,
  scheduledPublishChanges,
  scheduleLabels,
  scheduleProblem,
  zonedLocalToInstant,
} from "@/lib/course-schedule";

const JHB = "Africa/Johannesburg";

describe("time zones", () => {
  test("reads a wall-clock time in the district's zone", () => {
    expect(zonedLocalToInstant("2026-12-01T09:00", JHB)?.toISOString()).toBe(
      "2026-12-01T07:00:00.000Z",
    );
    expect(zonedLocalToInstant("2026-12-01T09:00", "UTC")?.toISOString()).toBe(
      "2026-12-01T09:00:00.000Z",
    );
  });

  test("handles daylight saving", () => {
    // London is UTC+1 in July and UTC+0 in December.
    expect(zonedLocalToInstant("2026-07-01T09:00", "Europe/London")?.toISOString()).toBe(
      "2026-07-01T08:00:00.000Z",
    );
    expect(zonedLocalToInstant("2026-12-01T09:00", "Europe/London")?.toISOString()).toBe(
      "2026-12-01T09:00:00.000Z",
    );
  });

  test("refuses text that isn't a date and time", () => {
    expect(zonedLocalToInstant("", JHB)).toBeNull();
    expect(zonedLocalToInstant("2026-02-30T09:00", JHB)).toBeNull();
    expect(zonedLocalToInstant("2026-12-01T25:00", JHB)).toBeNull();
    expect(zonedLocalToInstant("2026-12-01", JHB)).toBeNull();
  });

  test("shows an instant as the field's value, round trip", () => {
    const instant = new Date("2026-12-01T07:00:00Z");
    expect(instantToZonedLocal(instant, JHB)).toBe("2026-12-01T09:00");
    expect(zonedLocalToInstant(instantToZonedLocal(instant, JHB), JHB)).toEqual(instant);
  });

  test("formats with the year only when it differs", () => {
    const now = new Date("2026-11-27T10:00:00Z");
    expect(formatScheduleTime(new Date("2026-12-01T07:00:00Z"), JHB, now)).toBe("1 Dec 09:00");
    expect(formatScheduleTime(new Date("2027-02-28T21:59:00Z"), JHB, now)).toBe(
      "28 Feb 2027, 23:59",
    );
  });
});

describe("scheduleProblem", () => {
  test("unpublish must come after publish", () => {
    const publishAt = new Date("2026-12-01T07:00:00Z");
    expect(scheduleProblem({ publishAt, unpublishAt: null })).toBeNull();
    expect(scheduleProblem({ publishAt: null, unpublishAt: publishAt })).toBeNull();
    expect(
      scheduleProblem({ publishAt, unpublishAt: new Date("2026-12-02T07:00:00Z") }),
    ).toBeNull();
    expect(scheduleProblem({ publishAt, unpublishAt: publishAt })).toMatch(/after/);
    expect(scheduleProblem({ publishAt, unpublishAt: new Date("2026-11-30T07:00:00Z") })).toMatch(
      /after/,
    );
  });
});

describe("scheduledPublishChanges", () => {
  const now = new Date("2026-12-01T08:00:00Z");
  const before = new Date("2026-12-01T07:00:00Z");
  const earlier = new Date("2026-11-30T07:00:00Z");
  const later = new Date("2026-12-02T07:00:00Z");

  function course(overrides: Partial<ScheduledCourse>): ScheduledCourse {
    return {
      id: "c",
      title: "Course",
      published: false,
      publishAt: null,
      unpublishAt: null,
      lessonCount: 2,
      ...overrides,
    };
  }

  test("ignores courses with nothing due", () => {
    expect(
      scheduledPublishChanges(
        [course({}), course({ publishAt: later }), course({ unpublishAt: later })],
        now,
      ),
    ).toEqual([]);
  });

  test("publishes when due and clears only that date", () => {
    expect(
      scheduledPublishChanges([course({ publishAt: before, unpublishAt: later })], now),
    ).toEqual([
      {
        courseId: "c",
        title: "Course",
        action: "publish",
        clearPublishAt: true,
        clearUnpublishAt: false,
      },
    ]);
  });

  test("unpublishes when due", () => {
    const [change] = scheduledPublishChanges(
      [course({ published: true, unpublishAt: before })],
      now,
    );
    expect(change).toMatchObject({
      action: "unpublish",
      clearPublishAt: false,
      clearUnpublishAt: true,
    });
  });

  test("only clears the date when the course is already as scheduled", () => {
    const [publish] = scheduledPublishChanges(
      [course({ published: true, publishAt: before })],
      now,
    );
    expect(publish).toMatchObject({ action: "clear", clearPublishAt: true });
    const [unpublish] = scheduledPublishChanges([course({ unpublishAt: before })], now);
    expect(unpublish).toMatchObject({ action: "clear", clearUnpublishAt: true });
  });

  test("when both are due the later one wins and both are cleared", () => {
    const [ended] = scheduledPublishChanges(
      [course({ published: false, publishAt: earlier, unpublishAt: before })],
      now,
    );
    expect(ended).toMatchObject({ action: "clear", clearPublishAt: true, clearUnpublishAt: true });
    const [wasOn] = scheduledPublishChanges(
      [course({ published: true, publishAt: earlier, unpublishAt: before })],
      now,
    );
    expect(wasOn.action).toBe("unpublish");
  });

  test("doesn't publish a course without lessons, and keeps its date", () => {
    const [change] = scheduledPublishChanges([course({ publishAt: before, lessonCount: 0 })], now);
    expect(change).toMatchObject({ action: "blocked", clearPublishAt: false });
  });

  test("is due exactly at the time", () => {
    expect(scheduledPublishChanges([course({ publishAt: now })], now)[0]?.action).toBe("publish");
  });
});

describe("labels", () => {
  const now = new Date("2026-11-27T10:00:00Z");

  test("course list labels", () => {
    expect(
      scheduleLabels(
        {
          published: false,
          publishAt: new Date("2026-12-01T07:00:00Z"),
          unpublishAt: new Date("2027-02-28T21:59:00Z"),
        },
        JHB,
        now,
      ),
    ).toEqual(["Publishes 1 Dec 09:00", "Unpublishes 28 Feb 2027, 23:59"]);
    expect(
      scheduleLabels(
        { published: false, publishAt: new Date("2026-11-27T07:00:00Z"), unpublishAt: null },
        JHB,
        now,
      ),
    ).toEqual(["Publishing was due 27 Nov 09:00"]);
    expect(
      scheduleLabels({ published: true, publishAt: null, unpublishAt: null }, JHB, now),
    ).toEqual([]);
  });

  test("audit summary", () => {
    expect(
      scheduledChangeSummary(
        { action: "publish", title: "Essentials" },
        new Date("2026-12-01T07:00:00Z"),
        JHB,
      ),
    ).toBe('Published "Essentials" as scheduled for 1 Dec 09:00 Africa/Johannesburg.');
  });
});
