import { describe, expect, test } from "bun:test";
import type { Lesson, LessonProgress, LessonType } from "@prisma/client";

import { type CourseWithContent, computeCoursePercent, getLessonPercent } from "./courses";
import {
  coursePercentFromTotals,
  cursorAfter,
  formatReportDate,
  paginate,
  parsePage,
  parseReportQuery,
  REPORT_CSV_HEADERS,
  type ReportDbRow,
  reportCsvValues,
  reportQueryString,
  sqlLessonPercent,
  toReportRow,
} from "./reports";
import { roundForCompletion } from "./training-rounds";

const now = new Date("2026-11-26T00:00:00Z");

function lesson(
  id: string,
  durationSeconds: number,
  required: boolean,
  type: LessonType = "VIDEO",
): Lesson {
  return {
    id,
    moduleId: "m1",
    title: `Lesson ${id}`,
    type,
    captionsUrl: null,
    transcript: null,
    body: null,
    passPercent: 80,
    maxAttempts: null,
    mediaType: "LOCAL",
    vimeoId: null,
    youtubeId: null,
    videoUrl: "/videos/lesson.mp4",
    durationSeconds,
    sortOrder: 0,
    required,
    resourceUrl: null,
    resourceLabel: null,
    createdAt: now,
    updatedAt: now,
  };
}

function progress(lessonId: string, playedSeconds: number, completed = false): LessonProgress {
  return {
    id: `p-${lessonId}`,
    userId: "u1",
    lessonId,
    playedSeconds,
    maxPositionSeconds: playedSeconds,
    percentComplete: 0,
    completed,
    updatedAt: now,
  };
}

function course(lessons: Lesson[]): CourseWithContent {
  return {
    id: "c1",
    title: "Club Officer Essentials",
    slug: "club-officer-essentials",
    announcedAt: null,
    announcedByName: null,
    objectives: null,
    estimatedMinutes: 0,
    published: true,
    minWatchPercent: 90,
    minTotalPlayedSeconds: null,
    requireAttestation: true,
    enforceSequence: false,
    officerTraining: false,
    targetRoles: [],
    publishAt: null,
    unpublishAt: null,
    copiedFromId: null,
    createdAt: now,
    updatedAt: now,
    modules: [
      {
        id: "m1",
        courseId: "c1",
        title: "Only",
        description: null,
        resourceUrl: null,
        resourceLabel: null,
        sortOrder: 0,
        createdAt: now,
        updatedAt: now,
        lessons,
      },
    ],
  };
}

/** Deterministic pseudo-random numbers (mulberry32), so a failure can be reproduced. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * What the report's SQL does for one learner and course: the sum and count over required
 * lessons (each with sqlLessonPercent), then coursePercentFromTotals.
 */
function percentLikeSql(c: CourseWithContent, progressMap: Map<string, LessonProgress>) {
  const required = c.modules.flatMap((m) => m.lessons).filter((l) => l.required);
  const sum = required.reduce((total, l) => {
    const row = progressMap.get(l.id);
    return (
      total +
      sqlLessonPercent(l.type, row?.playedSeconds ?? 0, l.durationSeconds, row?.completed ?? false)
    );
  }, 0);
  return coursePercentFromTotals(sum, required.length);
}

describe("report percent matches computeCoursePercent", () => {
  test("sqlLessonPercent equals getLessonPercent for every small duration and watch time", () => {
    for (let duration = 0; duration <= 400; duration++) {
      for (let played = 0; played <= duration + 60; played++) {
        const expected = getLessonPercent(lesson("l", duration, true), progress("l", played));
        if (sqlLessonPercent("VIDEO", played, duration) !== expected) {
          throw new Error(
            `played ${played} of ${duration}: ${sqlLessonPercent("VIDEO", played, duration)} != ${expected}`,
          );
        }
      }
    }
  });

  test("halves round up like Math.round, including values double maths puts just below .5", () => {
    // 57/200*100 is 28.499999999999996 in doubles, so both give 28, not 29.
    expect(sqlLessonPercent("VIDEO", 57, 200)).toBe(
      getLessonPercent(lesson("l", 200, true), progress("l", 57)),
    );
    expect(sqlLessonPercent("VIDEO", 1, 8)).toBe(13); // 12.5 rounds up, where round-half-even gives 12
    expect(sqlLessonPercent("VIDEO", 5, 8)).toBe(63); // 62.5
    expect(sqlLessonPercent("VIDEO", 900, 100)).toBe(100);
    expect(sqlLessonPercent("VIDEO", 10, 0)).toBe(0);
  });

  test("random long lessons agree too", () => {
    const next = random(42);
    for (let i = 0; i < 50_000; i++) {
      const duration = Math.floor(next() * 20_000);
      const played = Math.floor(next() * duration * 1.2);
      const expected = getLessonPercent(lesson("l", duration, true), progress("l", played));
      expect(sqlLessonPercent("VIDEO", played, duration)).toBe(expected);
    }
  });

  test("reading and quiz lessons: 100 when completed, else 0, whatever was played", () => {
    for (const type of ["READING", "QUIZ"] as const) {
      for (const [played, duration, completed] of [
        [0, 0, false],
        [0, 0, true],
        [50, 100, false],
        [100, 100, false],
        [0, 300, true],
      ] as const) {
        const expected = getLessonPercent(
          lesson("l", duration, true, type),
          progress("l", played, completed),
        );
        expect(sqlLessonPercent(type, played, duration, completed)).toBe(expected);
        expect(expected).toBe(completed ? 100 : 0);
      }
    }
  });

  test("a completed video still counts by watch time, as getLessonPercent does", () => {
    expect(sqlLessonPercent("VIDEO", 10, 100, true)).toBe(
      getLessonPercent(lesson("l", 100, true), progress("l", 10, true)),
    );
  });

  test("random courses: lesson types, required and optional, zero durations, missing progress", () => {
    const next = random(7);
    const types: LessonType[] = ["VIDEO", "VIDEO", "READING", "QUIZ"];
    for (let i = 0; i < 5_000; i++) {
      const count = Math.floor(next() * 12);
      const lessons = Array.from({ length: count }, (_, index) =>
        lesson(
          `l${index}`,
          next() < 0.15 ? 0 : 1 + Math.floor(next() * 3_600),
          next() < 0.8,
          types[Math.floor(next() * types.length)],
        ),
      );
      const progressMap = new Map<string, LessonProgress>();
      for (const l of lessons) {
        if (next() < 0.7) {
          const played = Math.floor(next() * (l.durationSeconds || 300) * 1.3);
          progressMap.set(l.id, progress(l.id, played, next() < 0.5));
        }
      }
      const c = course(lessons);
      expect(percentLikeSql(c, progressMap)).toBe(computeCoursePercent(c, progressMap));
    }
  });

  test("a course with no required lessons is 0%", () => {
    expect(coursePercentFromTotals(0, 0)).toBe(0);
    const c = course([lesson("a", 100, false)]);
    expect(percentLikeSql(c, new Map([["a", progress("a", 100)]]))).toBe(0);
    expect(computeCoursePercent(c, new Map([["a", progress("a", 100)]]))).toBe(0);
  });
});

describe("parseReportQuery", () => {
  test("reads filters and the page, trimming and dropping empty values", () => {
    const { filters, page } = parseReportQuery(
      new URLSearchParams({
        courseId: "c1",
        district: " 74 ",
        clubNumber: "0009682",
        officerRole: "Club President",
        status: "COMPLETED",
        page: "3",
      }),
    );
    expect(filters).toEqual({
      courseId: "c1",
      district: "74",
      clubNumber: "9682",
      officerRole: "Club President",
      status: "COMPLETED",
    });
    expect(page).toBe(3);
  });

  test("ignores unknown statuses, empty values and bad pages", () => {
    expect(parseReportQuery({ status: "DONE", district: "", page: "-1" })).toEqual({
      filters: {},
      page: 1,
    });
    expect(parseReportQuery({ page: ["2", "5"], clubNumber: "abc" })).toEqual({
      filters: { clubNumber: "abc" },
      page: 2,
    });
  });

  test("parsePage", () => {
    expect(parsePage(undefined)).toBe(1);
    expect(parsePage("0")).toBe(1);
    expect(parsePage("1.5")).toBe(1);
    expect(parsePage("12")).toBe(12);
    expect(parsePage("99999999999")).toBe(1);
  });

  test("reportQueryString round-trips through parseReportQuery", () => {
    const filters = { courseId: "c1", status: "IN_PROGRESS" as const };
    const query = reportQueryString(filters, { page: 2, format: undefined });
    expect(query).toBe("courseId=c1&status=IN_PROGRESS&page=2");
    expect(parseReportQuery(new URLSearchParams(query))).toEqual({ filters, page: 2 });
  });
});

describe("paginate", () => {
  test("works out offsets and the rows shown", () => {
    expect(paginate(120, 2, 50)).toEqual({
      page: 2,
      pageSize: 50,
      pageCount: 3,
      total: 120,
      offset: 50,
      from: 51,
      to: 100,
    });
    expect(paginate(120, 3, 50)).toMatchObject({ offset: 100, from: 101, to: 120 });
  });

  test("an empty report has one empty page", () => {
    expect(paginate(0, 4, 50)).toEqual({
      page: 1,
      pageSize: 50,
      pageCount: 1,
      total: 0,
      offset: 0,
      from: 0,
      to: 0,
    });
  });

  test("a page past the end moves to the last page", () => {
    expect(paginate(101, 9, 50)).toMatchObject({ page: 3, offset: 100, from: 101, to: 101 });
    expect(paginate(50, 2, 50)).toMatchObject({ page: 1, pageCount: 1, to: 50 });
  });
});

const dbRow: ReportDbRow = {
  progressId: "cp1",
  userId: "u1",
  name: "Ana Pillay",
  email: "ana@example.test",
  memberNumber: "1234",
  clubNumber: "9682",
  clubName: "=Speakers",
  district: "74",
  officerRole: null,
  courseId: "c1",
  courseTitle: "Club Officer Essentials",
  status: "IN_PROGRESS",
  enrolledAt: now,
  lastActivity: new Date("2026-11-20T08:00:00Z"),
  completedAt: null,
  lessonPercentSum: 250,
  requiredLessons: 3,
  timesCompleted: 2,
  lastCompletedAt: new Date("2026-05-01T09:00:00Z"),
};

describe("toReportRow", () => {
  test("shapes a database row for the panel and CSV", () => {
    expect(toReportRow(dbRow)).toEqual({
      progressId: "cp1",
      userId: "u1",
      name: "Ana Pillay",
      email: "ana@example.test",
      memberNumber: "1234",
      clubNumber: "9682",
      clubName: "=Speakers",
      district: "74",
      officerRole: "",
      courseId: "c1",
      courseTitle: "Club Officer Essentials",
      status: "IN_PROGRESS",
      statusLabel: "In progress",
      percent: 83,
      lastActivity: "2026-11-20T08:00:00.000Z",
      // Retaking for a new round: the last completion on record still shows.
      completedAt: "2026-05-01T09:00:00.000Z",
      timesCompleted: 2,
      completedRound: null,
      fromCompletion: false,
    });
  });

  test("the current attempt's completion wins over older ones", () => {
    const row = toReportRow({
      ...dbRow,
      status: "COMPLETED",
      completedAt: new Date("2026-11-21T00:00:00Z"),
      lastCompletedAt: new Date("2026-11-21T00:00:00Z"),
    });
    expect(row.completedAt).toBe("2026-11-21T00:00:00.000Z");
  });

  test("numbers that arrive as bigint are converted", () => {
    const row = toReportRow({
      ...dbRow,
      lessonPercentSum: BigInt(300) as unknown as number,
      requiredLessons: BigInt(3) as unknown as number,
      timesCompleted: BigInt(0) as unknown as number,
      lastCompletedAt: null,
    });
    expect(row.percent).toBe(100);
    expect(row.timesCompleted).toBe(0);
    expect(row.completedAt).toBeNull();
  });

  test("CSV values line up with the headers", () => {
    const values = reportCsvValues(toReportRow(dbRow));
    expect(values).toHaveLength(REPORT_CSV_HEADERS.length);
    expect(values[REPORT_CSV_HEADERS.indexOf("Club name")]).toBe("=Speakers");
    expect(values[REPORT_CSV_HEADERS.indexOf("Times completed")]).toBe(2);
  });

  test("cursorAfter keeps the sort columns", () => {
    expect(cursorAfter(toReportRow(dbRow))).toEqual({
      name: "Ana Pillay",
      userId: "u1",
      courseTitle: "Club Officer Essentials",
      courseId: "c1",
    });
  });
});

describe("toReportRow with several roles", () => {
  test("prints every role", () => {
    const row = toReportRow({
      ...dbRow,
      officerRole: "Club Secretary",
      additionalOfficerRoles: ["Club Treasurer"],
    });
    expect(row.officerRole).toBe("Club Secretary + Club Treasurer");
  });
});

describe("toReportRow and the completion's club and role (8.7)", () => {
  const completion = {
    shownCompletedAt: new Date("2026-07-10T22:30:00Z"),
    completionClubNumber: "5555",
    completionClubName: "Pinelands Club",
    completionDistrict: "74",
    completionOfficerRole: "Club Secretary",
    completionAdditionalOfficerRoles: [],
  };
  const rounds = [
    {
      id: "r1",
      name: "Round 1",
      startsOn: new Date("2026-06-01T00:00:00Z"),
      endsOn: new Date("2026-07-10T00:00:00Z"),
    },
    {
      id: "r2",
      name: "Round 2",
      startsOn: new Date("2026-07-11T00:00:00Z"),
      endsOn: new Date("2026-08-31T00:00:00Z"),
    },
  ];
  const roundOf = (timeZone: string) => (completedAt: Date) =>
    roundForCompletion(rounds, completedAt, timeZone)?.name ?? null;
  const profile = { ...dbRow, officerRole: "Vice President Education", clubNumber: "9682" };

  test("a completed row shows the club and role it was earned under", () => {
    const row = toReportRow({
      ...profile,
      ...completion,
      status: "COMPLETED",
      completedAt: completion.shownCompletedAt,
    });
    expect(row).toMatchObject({
      clubNumber: "5555",
      clubName: "Pinelands Club",
      officerRole: "Club Secretary",
      fromCompletion: true,
    });
  });

  test("a learner retaking the course shows today's profile", () => {
    const row = toReportRow({ ...profile, ...completion, status: "IN_PROGRESS" });
    expect(row).toMatchObject({ officerRole: "Vice President Education", fromCompletion: false });
  });

  test("a round's report shows the completion in it, whatever the status now", () => {
    const row = toReportRow(
      { ...profile, ...completion, status: "IN_PROGRESS", lastCompletedAt: new Date() },
      { byRound: true, roundOf: roundOf("Africa/Johannesburg") },
    );
    expect(row.completedAt).toBe("2026-07-10T22:30:00.000Z");
    expect(row.officerRole).toBe("Club Secretary");
    // 22:30 UTC on 10 July is 00:30 on 11 July in Johannesburg: Round 2's first day.
    expect(row.completedRound).toBe("Round 2");
  });

  test("names the round in UTC", () => {
    const row = toReportRow(
      { ...profile, ...completion, status: "COMPLETED", completedAt: completion.shownCompletedAt },
      { roundOf: roundOf("UTC") },
    );
    expect(row.completedRound).toBe("Round 1");
  });

  test("the CSV has the round", () => {
    const values = reportCsvValues(
      toReportRow(
        {
          ...profile,
          ...completion,
          status: "COMPLETED",
          completedAt: completion.shownCompletedAt,
        },
        { roundOf: roundOf("UTC") },
      ),
    );
    expect(values[REPORT_CSV_HEADERS.indexOf("Round")]).toBe("Round 1");
  });

  test("parseReportQuery keeps the round", () => {
    expect(parseReportQuery(new URLSearchParams("roundId=r2")).filters).toEqual({ roundId: "r2" });
  });
});

describe("formatReportDate", () => {
  test("writes dates as the rest of the app does, in the district's time zone", () => {
    expect(formatReportDate("2026-07-10T08:00:00.000Z")).toBe("10 Jul 2026");
    expect(formatReportDate("2026-07-10T22:30:00.000Z", "Africa/Johannesburg")).toBe("11 Jul 2026");
    expect(formatReportDate(null)).toBe("—");
    expect(formatReportDate("not a date")).toBe("—");
  });
});
