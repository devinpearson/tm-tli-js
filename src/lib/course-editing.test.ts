import { describe, expect, test } from "bun:test";

import {
  applyOrder,
  courseDeleteImpact,
  courseDeleteSummary,
  editorAuditData,
  formatDurationInput,
  isSameIdSet,
  isVimeoId,
  lessonDeleteImpact,
  MAX_DURATION_SECONDS,
  moduleDeleteImpact,
  moduleDeleteSummary,
  moveById,
  moveIndex,
  normalizeMediaDuration,
  parseDurationInput,
  parseVimeoOEmbed,
  vimeoOEmbedUrl,
} from "./course-editing";

describe("parseDurationInput", () => {
  test.each([
    ["270", 270],
    [" 270 ", 270],
    ["0", 0],
    ["4:30", 270],
    ["04:30", 270],
    ["0:45", 45],
    ["90:00", 5400],
    ["1:02:03", 3723],
    ["0:00:59", 59],
  ])("reads %p as %p seconds", (input, expected) => {
    expect(parseDurationInput(input)).toBe(expected);
  });

  test.each([
    "",
    "   ",
    "abc",
    "4.5",
    "-30",
    "4:75",
    "1:60:00",
    "4:",
    ":30",
    "1:2:3:4",
    "4m30s",
    "25:00:00",
    String(MAX_DURATION_SECONDS + 1),
  ])("refuses %p", (input) => {
    expect(parseDurationInput(input)).toBeNull();
  });
});

describe("formatDurationInput", () => {
  test.each([
    [270, "4:30"],
    [45, "0:45"],
    [0, "0:00"],
    [600, "10:00"],
    [3723, "1:02:03"],
    [269.6, "4:30"],
    [-5, "0:00"],
    [Number.NaN, "0:00"],
  ])("shows %p as %p", (seconds, expected) => {
    expect(formatDurationInput(seconds)).toBe(expected);
  });

  test("round-trips through parseDurationInput", () => {
    for (const seconds of [1, 59, 60, 270, 3599, 3600, 7322]) {
      expect(parseDurationInput(formatDurationInput(seconds))).toBe(seconds);
    }
  });
});

describe("normalizeMediaDuration", () => {
  test("rounds a reported length to whole seconds", () => {
    expect(normalizeMediaDuration(269.53)).toBe(270);
    expect(normalizeMediaDuration("212")).toBe(212);
  });

  test.each([
    0,
    -1,
    0.2,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    MAX_DURATION_SECONDS + 1,
    null,
    undefined,
    "",
    "abc",
    {},
  ])("refuses %p", (value) => {
    expect(normalizeMediaDuration(value)).toBeNull();
  });
});

describe("Vimeo oEmbed", () => {
  test("accepts numeric IDs", () => {
    expect(isVimeoId("123456789")).toBe(true);
    expect(isVimeoId(" 123456789 ")).toBe(true);
  });

  test.each(["", "abc", "https://vimeo.com/123", "123/abc", "123/../../x", "123?x=1", "12 34"])(
    "refuses %p as an ID",
    (value) => {
      expect(isVimeoId(value)).toBe(false);
      expect(vimeoOEmbedUrl(value)).toBeNull();
    },
  );

  test("builds the oEmbed address for the video page", () => {
    expect(vimeoOEmbedUrl("76979871")).toBe(
      "https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F76979871",
    );
  });

  test("reads the duration from the answer", () => {
    expect(parseVimeoOEmbed({ type: "video", title: "Intro", duration: 62 })).toBe(62);
  });

  test.each([null, "text", 42, {}, { duration: 0 }, { duration: "soon" }, { title: "x" }])(
    "has no duration in %p",
    (body) => {
      expect(parseVimeoOEmbed(body)).toBeNull();
    },
  );
});

describe("ordering", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];

  test("moveIndex moves an item and leaves the original alone", () => {
    expect(moveIndex(items, 0, 2).map((item) => item.id)).toEqual(["b", "c", "a"]);
    expect(moveIndex(items, 2, 0).map((item) => item.id)).toEqual(["c", "a", "b"]);
    expect(items.map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  test("moveIndex ignores out-of-range moves", () => {
    expect(moveIndex(items, 0, -1).map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(moveIndex(items, 2, 3).map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(moveIndex(items, 5, 0).map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  test("moveById moves one place, and not past the ends", () => {
    expect(moveById(items, "b", "up").map((item) => item.id)).toEqual(["b", "a", "c"]);
    expect(moveById(items, "b", "down").map((item) => item.id)).toEqual(["a", "c", "b"]);
    expect(moveById(items, "a", "up").map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(moveById(items, "c", "down").map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(moveById(items, "zz", "down").map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  test("applyOrder follows the ids and keeps unnamed items at the end", () => {
    expect(applyOrder(items, ["c", "a", "b"]).map((item) => item.id)).toEqual(["c", "a", "b"]);
    expect(applyOrder(items, ["c", "x"]).map((item) => item.id)).toEqual(["c", "a", "b"]);
  });

  test("isSameIdSet needs every id exactly once", () => {
    expect(isSameIdSet(["a", "b", "c"], ["c", "a", "b"])).toBe(true);
    expect(isSameIdSet([], [])).toBe(true);
    expect(isSameIdSet(["a", "b", "c"], ["a", "b"])).toBe(false);
    expect(isSameIdSet(["a", "b"], ["a", "b", "c"])).toBe(false);
    expect(isSameIdSet(["a", "b", "c"], ["a", "a", "b"])).toBe(false);
    expect(isSameIdSet(["a", "b"], ["a", "x"])).toBe(false);
  });
});

describe("delete confirmations", () => {
  test("a course nobody started", () => {
    expect(courseDeleteImpact({ enrolled: 0, completed: 0, completionRecords: 0 })).toEqual([
      "No learners have started it.",
    ]);
  });

  test("a course with learners and completions", () => {
    const lines = courseDeleteImpact({
      enrolled: 12,
      completed: 4,
      completionRecords: 5,
      officerTraining: true,
    });
    expect(lines[0]).toBe(
      "12 learners are enrolled, 4 of them completed it. Their progress in this course is deleted.",
    );
    expect(lines[1]).toContain("5 completion records and their certificates stay on record");
    expect(lines[2]).toContain("no longer count for clubs in training rounds");
  });

  test("one learner, one completion, not officer training", () => {
    const lines = courseDeleteImpact({ enrolled: 1, completed: 1, completionRecords: 1 });
    expect(lines[0]).toStartWith("1 learner is enrolled, 1 of them completed it.");
    expect(lines[1]).toStartWith("1 completion record and its certificate stay");
    expect(lines).toHaveLength(2);
  });

  test("modules and lessons", () => {
    expect(moduleDeleteImpact({ lessons: 0, learners: 0 })).toBe("It has no lessons.");
    expect(moduleDeleteImpact({ lessons: 1, learners: 0 })).toBe("Its lesson goes too.");
    expect(moduleDeleteImpact({ lessons: 3, learners: 2 })).toBe(
      "Its 3 lessons go too. 2 learners have progress on these lessons, which is deleted.",
    );
    expect(lessonDeleteImpact({ learners: 0 })).toBe("No learner has watched it yet.");
    expect(lessonDeleteImpact({ learners: 1 })).toBe(
      "1 learner has progress on it, which is deleted.",
    );
  });
});

describe("audit summaries", () => {
  test("course deletion", () => {
    expect(
      courseDeleteSummary({
        title: "Officer Basics",
        enrolled: 3,
        completed: 1,
        completionRecords: 2,
      }),
    ).toBe(
      'Deleted course "Officer Basics" (3 learners enrolled, 1 completed). 2 completion records kept.',
    );
    expect(
      courseDeleteSummary({ title: "Draft", enrolled: 0, completed: 0, completionRecords: 0 }),
    ).toBe('Deleted course "Draft" (0 learners enrolled, 0 completed).');
  });

  test("module deletion", () => {
    expect(
      moduleDeleteSummary({
        courseTitle: "Officer Basics",
        moduleTitle: "Welcome",
        lessons: 1,
        learners: 4,
      }),
    ).toBe('Deleted module "Welcome" from "Officer Basics" (1 lesson, progress of 4 learners).');
  });
});

describe("editorAuditData", () => {
  test("labels the actor like the rest of the audit log", () => {
    const data = editorAuditData({
      actor: { id: "u1", name: "Ada", email: "ada@example.com" },
      action: "course.delete",
      courseId: "c1",
      summary: "Deleted",
    });
    expect(data).toEqual({
      actorId: "u1",
      actorName: "Ada <ada@example.com>",
      action: "course.delete",
      targetUserId: null,
      courseId: "c1",
      summary: "Deleted",
    });
    expect(
      editorAuditData({
        actor: { id: "u1", name: " ", email: "ada@example.com" },
        action: "module.delete",
        courseId: "c1",
        summary: "x",
      }).actorName,
    ).toBe("ada@example.com");
  });
});
