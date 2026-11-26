import { describe, expect, test } from "bun:test";

import {
  formatRate,
  type LessonRef,
  lessonDropOff,
  niceCeiling,
  orderLessons,
  pickDropOffCourse,
  rate,
  startOfUtcWeek,
  summariseCourses,
  summariseQuizzes,
  weeklyCompletionSeries,
  weeklySeriesStart,
} from "./admin-stats";

// A Thursday.
const now = new Date("2026-11-26T15:30:00Z");

describe("startOfUtcWeek", () => {
  test("returns Monday midnight UTC", () => {
    expect(startOfUtcWeek(now).toISOString()).toBe("2026-11-23T00:00:00.000Z");
  });

  test("keeps a Monday and moves a Sunday back six days", () => {
    expect(startOfUtcWeek(new Date("2026-11-23T00:00:00Z")).toISOString()).toBe(
      "2026-11-23T00:00:00.000Z",
    );
    expect(startOfUtcWeek(new Date("2026-11-29T23:59:59Z")).toISOString()).toBe(
      "2026-11-23T00:00:00.000Z",
    );
  });
});

describe("weeklyCompletionSeries", () => {
  test("starts eleven weeks before the current week", () => {
    expect(weeklySeriesStart(now).toISOString()).toBe("2026-09-07T00:00:00.000Z");
  });

  test("returns twelve weeks, oldest first, with gaps as zero", () => {
    const series = weeklyCompletionSeries(
      [
        { week: new Date("2026-11-23T00:00:00Z"), count: 4 },
        { week: new Date("2026-09-07T00:00:00Z"), count: 2 },
      ],
      now,
    );
    expect(series).toHaveLength(12);
    expect(series[0]).toEqual({ weekStart: new Date("2026-09-07T00:00:00Z"), count: 2 });
    expect(series[11]).toEqual({ weekStart: new Date("2026-11-23T00:00:00Z"), count: 4 });
    expect(series.slice(1, 11).every((w) => w.count === 0)).toBe(true);
  });

  test("buckets any date in a week and ignores rows outside the range", () => {
    const series = weeklyCompletionSeries(
      [
        { week: new Date("2026-11-25T10:00:00Z"), count: 1 },
        { week: new Date("2026-11-23T00:00:00Z"), count: 2 },
        { week: new Date("2026-08-31T00:00:00Z"), count: 9 },
        { week: new Date("2026-11-30T00:00:00Z"), count: 9 },
      ],
      now,
    );
    expect(series[11].count).toBe(3);
    expect(series.reduce((sum, w) => sum + w.count, 0)).toBe(3);
  });
});

describe("rate", () => {
  test("rounds to a whole percent", () => {
    expect(rate(1, 3)).toBe(33);
    expect(rate(2, 3)).toBe(67);
    expect(rate(0, 5)).toBe(0);
  });

  test("is null with nothing to divide by", () => {
    expect(rate(0, 0)).toBeNull();
    expect(formatRate(null)).toBe("–");
    expect(formatRate(50)).toBe("50%");
  });
});

describe("niceCeiling", () => {
  test("rounds up to 1, 2, 5 or 10 times a power of ten", () => {
    expect(niceCeiling(0)).toBe(1);
    expect(niceCeiling(1)).toBe(1);
    expect(niceCeiling(3)).toBe(5);
    expect(niceCeiling(7)).toBe(10);
    expect(niceCeiling(10)).toBe(10);
    expect(niceCeiling(11)).toBe(20);
    expect(niceCeiling(240)).toBe(500);
  });
});

const courses = [
  { id: "a", title: "Area Directors", slug: "area" },
  { id: "b", title: "Club Presidents", slug: "president" },
  { id: "c", title: "Treasurers", slug: "treasurer" },
];

describe("summariseCourses", () => {
  const summaries = summariseCourses(courses, [
    { courseId: "b", status: "NOT_STARTED", count: 1 },
    { courseId: "b", status: "IN_PROGRESS", count: 2 },
    { courseId: "b", status: "COMPLETED", count: 1 },
    { courseId: "a", status: "COMPLETED", count: 3 },
    { courseId: "unpublished", status: "COMPLETED", count: 8 },
  ]);

  test("keeps course order and counts each status", () => {
    expect(summaries.map((s) => s.id)).toEqual(["a", "b", "c"]);
    expect(summaries[1]).toMatchObject({
      enrolled: 4,
      notStarted: 1,
      inProgress: 2,
      completed: 1,
      completionRate: 25,
    });
    expect(summaries[0]).toMatchObject({ enrolled: 3, completed: 3, completionRate: 100 });
  });

  test("gives a course with no enrolments zeros and no rate", () => {
    expect(summaries[2]).toMatchObject({ enrolled: 0, completed: 0, completionRate: null });
  });
});

describe("pickDropOffCourse", () => {
  const summaries = [
    { slug: "area", enrolled: 3 },
    { slug: "president", enrolled: 5 },
    { slug: "treasurer", enrolled: 5 },
  ];

  test("uses the requested course", () => {
    expect(pickDropOffCourse(summaries, "area")?.slug).toBe("area");
  });

  test("falls back to the most enrolments, the first on a tie", () => {
    expect(pickDropOffCourse(summaries)?.slug).toBe("president");
    expect(pickDropOffCourse(summaries, "deleted-course")?.slug).toBe("president");
  });

  test("is the first course when nobody is enrolled, and null with no courses", () => {
    expect(pickDropOffCourse([{ slug: "x", enrolled: 0 }])?.slug).toBe("x");
    expect(pickDropOffCourse([])).toBeNull();
  });
});

function lessonRef(id: string, moduleSortOrder: number, sortOrder: number): LessonRef {
  return {
    id,
    title: `Lesson ${id}`,
    required: true,
    sortOrder,
    moduleTitle: `Module ${moduleSortOrder}`,
    moduleSortOrder,
  };
}

describe("orderLessons", () => {
  test("sorts by module, then lesson, keeping input order on ties", () => {
    const ordered = orderLessons([
      lessonRef("m2-l0", 2, 0),
      lessonRef("m1-l1", 1, 1),
      lessonRef("m1-l0-first", 1, 0),
      lessonRef("m1-l0-second", 1, 0),
    ]);
    expect(ordered.map((l) => l.id)).toEqual(["m1-l0-first", "m1-l0-second", "m1-l1", "m2-l0"]);
  });
});

describe("lessonDropOff", () => {
  test("counts started (completed included) and completed per lesson, in course order", () => {
    const rows = lessonDropOff(
      [lessonRef("second", 1, 1), lessonRef("first", 1, 0), lessonRef("third", 2, 0)],
      [
        { lessonId: "first", completed: true, count: 6 },
        { lessonId: "first", completed: false, count: 2 },
        { lessonId: "second", completed: false, count: 3 },
        { lessonId: "second", completed: true, count: 1 },
      ],
      10,
    );
    expect(rows.map((r) => [r.id, r.position, r.started, r.completed])).toEqual([
      ["first", 1, 8, 6],
      ["second", 2, 4, 1],
      ["third", 3, 0, 0],
    ]);
    expect(rows[0]).toMatchObject({ startedRate: 80, completedRate: 60 });
  });

  test("has no rates when nobody is enrolled", () => {
    const [row] = lessonDropOff([lessonRef("only", 0, 0)], [], 0);
    expect(row).toMatchObject({ started: 0, startedRate: null, completedRate: null });
  });
});

describe("summariseQuizzes", () => {
  test("pass rate over learners who tried, attempts per learner, zeros for untried quizzes", () => {
    const rows = summariseQuizzes(
      [
        { lessonId: "q1", lessonTitle: "Check 1", courseTitle: "C" },
        { lessonId: "q2", lessonTitle: "Check 2", courseTitle: "C" },
      ],
      [{ lessonId: "q1", attempts: 7, learners: 3, passed: 2 }],
    );
    expect(rows[0]).toMatchObject({ attempts: 7, learners: 3, passed: 2, passRate: 67 });
    expect(rows[0].attemptsPerLearner).toBe(2.3);
    expect(rows[1]).toMatchObject({ attempts: 0, passRate: null, attemptsPerLearner: null });
  });
});
