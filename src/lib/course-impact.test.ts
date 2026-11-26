import { describe, expect, test } from "bun:test";

import {
  changedAfterCompletionLabel,
  lessonChangeNotice,
  lessonChangeRaisesRequirements,
  raisedRequirements,
  requirementImpactMessage,
} from "./course-impact";

const current = { minWatchPercent: 90, minTotalPlayedSeconds: null, requireAttestation: false };

describe("raisedRequirements", () => {
  test("a higher watch requirement raises it, a lower or equal one doesn't", () => {
    expect(raisedRequirements(current, { minWatchPercent: 95 })).toEqual(["minWatchPercent"]);
    expect(raisedRequirements(current, { minWatchPercent: 90 })).toEqual([]);
    expect(raisedRequirements(current, { minWatchPercent: 50 })).toEqual([]);
    expect(raisedRequirements(current, { minWatchPercent: Number.NaN })).toEqual([]);
  });

  test("setting or raising the minimum total watch time raises it; clearing it doesn't", () => {
    expect(raisedRequirements(current, { minTotalPlayedSeconds: 1800 })).toEqual([
      "minTotalPlayedSeconds",
    ]);
    const withTotal = { ...current, minTotalPlayedSeconds: 1800 };
    expect(raisedRequirements(withTotal, { minTotalPlayedSeconds: 1200 })).toEqual([]);
    expect(raisedRequirements(withTotal, { minTotalPlayedSeconds: null })).toEqual([]);
  });

  test("turning attestation on raises it, turning it off doesn't", () => {
    expect(raisedRequirements(current, { requireAttestation: true })).toEqual([
      "requireAttestation",
    ]);
    expect(
      raisedRequirements({ ...current, requireAttestation: true }, { requireAttestation: false }),
    ).toEqual([]);
  });

  test("lists every raised rule in one change", () => {
    expect(
      raisedRequirements(current, {
        minWatchPercent: 100,
        minTotalPlayedSeconds: 60,
        requireAttestation: true,
      }),
    ).toEqual(["minWatchPercent", "minTotalPlayedSeconds", "requireAttestation"]);
  });
});

describe("lessonChangeRaisesRequirements", () => {
  test("adding a required lesson or making one required", () => {
    expect(lessonChangeRaisesRequirements(null, { required: true })).toBe(true);
    expect(lessonChangeRaisesRequirements({ required: false }, { required: true })).toBe(true);
  });

  test("optional lessons, unchanged ones and removals don't", () => {
    expect(lessonChangeRaisesRequirements(null, { required: false })).toBe(false);
    expect(lessonChangeRaisesRequirements({ required: true }, { required: true })).toBe(false);
    expect(lessonChangeRaisesRequirements({ required: true }, { required: false })).toBe(false);
    expect(lessonChangeRaisesRequirements({ required: true }, null)).toBe(false);
  });
});

describe("wording", () => {
  test("requirement warning", () => {
    expect(requirementImpactMessage({ completed: 3, inProgress: 5 })).toBe(
      "Learners affected: 3 completed (they keep their completion), 5 in progress (they'll need to meet the new requirement).",
    );
    expect(requirementImpactMessage({ completed: 0, inProgress: 0 })).toBeNull();
  });

  test("lesson notice", () => {
    expect(lessonChangeNotice({ completed: 12, inProgress: 4 })).toBe(
      "12 learners have completed this course and 4 are part-way through. Adding or requiring lessons changes what those 4 learners still need; completions are kept.",
    );
    expect(lessonChangeNotice({ completed: 1, inProgress: 1 })).toBe(
      "1 learner has completed this course and 1 is part-way through. Adding or requiring lessons changes what that learner still needs; completions are kept.",
    );
    expect(lessonChangeNotice({ completed: 2, inProgress: 0 })).toBe(
      "2 learners have completed this course and none are part-way through. Adding or requiring lessons doesn't change anyone's completion.",
    );
    expect(lessonChangeNotice({ completed: 0, inProgress: 0 })).toBeNull();
  });

  test("lessons a completed learner hasn't met", () => {
    const completedAt = new Date("2026-11-20T00:00:00Z");
    expect(
      changedAfterCompletionLabel({ createdAt: new Date("2026-11-21T00:00:00Z") }, completedAt),
    ).toBe("Added after you completed this course");
    expect(
      changedAfterCompletionLabel({ createdAt: new Date("2026-11-01T00:00:00Z") }, completedAt),
    ).toBe("Updated after you completed this course");
  });
});
