import { describe, expect, test } from "bun:test";

import {
  compareProgress,
  type MergeCourseProgress,
  type MergeSide,
  mergeConfirmed,
  mergeCounts,
  mergeSummary,
  planUserMerge,
  refuseMerge,
} from "@/lib/user-merge";

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

function side(id: string, rows: Partial<MergeSide> = {}): MergeSide {
  return {
    user: {
      id,
      name: id === "keep" ? "Ann Keep" : "Ann Dup",
      email: `${id}@example.test`,
      memberNumber: id === "keep" ? "PN-1" : "PN-2",
      role: "LEARNER",
    },
    courseProgress: [],
    lessonProgress: [],
    trainingCredits: [],
    leaderScopes: [],
    completions: 0,
    quizAttempts: 0,
    uploads: 0,
    ...rows,
  };
}

function progress(overrides: Partial<MergeCourseProgress>): MergeCourseProgress {
  return {
    id: "cp",
    courseId: "c1",
    courseTitle: "Club President training",
    status: "IN_PROGRESS",
    percent: 0,
    completedAt: null,
    totalPlayedSeconds: 0,
    lastReminderAt: null,
    updatedAt: day(1),
    attestationId: null,
    ...overrides,
  };
}

describe("refuseMerge", () => {
  test("refuses the same account and an admin duplicate", () => {
    const keep = side("keep").user;
    expect(refuseMerge(keep, keep)).toBe("SAME_ACCOUNT");
    expect(refuseMerge(keep, { ...side("dup").user, role: "ADMIN" })).toBe("DUPLICATE_IS_ADMIN");
    expect(refuseMerge({ ...keep, role: "ADMIN" }, side("dup").user)).toBeNull();
  });
});

describe("compareProgress", () => {
  test("completed beats in progress beats not started, then percent, then recency", () => {
    const completed = progress({ status: "COMPLETED", completedAt: day(1) });
    const far = progress({ status: "IN_PROGRESS", percent: 90 });
    const near = progress({ status: "IN_PROGRESS", percent: 10, updatedAt: day(9) });
    const none = progress({ status: "NOT_STARTED" });
    expect(compareProgress(completed, far)).toBeGreaterThan(0);
    expect(compareProgress(far, near)).toBeGreaterThan(0);
    expect(compareProgress(near, none)).toBeGreaterThan(0);
    expect(
      compareProgress(
        progress({ status: "COMPLETED", completedAt: day(5) }),
        progress({ status: "COMPLETED", completedAt: day(2) }),
      ),
    ).toBeGreaterThan(0);
    expect(compareProgress(progress({ updatedAt: day(3) }), progress({ updatedAt: day(2) }))).toBe(
      86_400_000,
    );
  });
});

describe("planUserMerge", () => {
  test("moves what doesn't conflict", () => {
    const plan = planUserMerge(
      side("keep"),
      side("dup", {
        courseProgress: [progress({ id: "d-cp" })],
        lessonProgress: [
          {
            id: "d-lp",
            lessonId: "l1",
            playedSeconds: 3,
            maxPositionSeconds: 3,
            percentComplete: 50,
            completed: false,
          },
        ],
        trainingCredits: [{ id: "d-tc", roundId: "r1", roundName: "Round 1" }],
        leaderScopes: [{ id: "d-ls", level: "AREA", district: "74", division: "D", area: "01" }],
        completions: 2,
        quizAttempts: 3,
        uploads: 1,
      }),
    );
    expect(plan.courseProgress).toEqual({ move: ["d-cp"], conflicts: [] });
    expect(plan.lessonProgress).toEqual({ move: ["d-lp"], conflicts: [] });
    expect(plan.trainingCredits).toEqual({ move: ["d-tc"], drop: [] });
    expect(plan.leaderScopes).toEqual({ move: ["d-ls"], drop: [] });
    expect(mergeCounts(plan)).toMatchObject({
      courses: 1,
      completions: 2,
      quizAttempts: 3,
      uploads: 1,
      trainingCredits: 1,
    });
  });

  test("keeps the duplicate's completed progress over the kept account's in-progress one", () => {
    const plan = planUserMerge(
      side("keep", {
        courseProgress: [
          progress({
            id: "k-cp",
            percent: 80,
            totalPlayedSeconds: 500,
            attestationId: "k-att",
            lastReminderAt: day(4),
          }),
        ],
      }),
      side("dup", {
        courseProgress: [
          progress({
            id: "d-cp",
            status: "COMPLETED",
            percent: 100,
            completedAt: day(2),
            totalPlayedSeconds: 300,
          }),
        ],
      }),
    );
    expect(plan.courseProgress.move).toEqual([]);
    expect(plan.courseProgress.conflicts).toEqual([
      {
        courseId: "c1",
        courseTitle: "Club President training",
        winner: "duplicate",
        winnerId: "d-cp",
        loserId: "k-cp",
        keptStatus: "COMPLETED",
        droppedStatus: "IN_PROGRESS",
        update: { totalPlayedSeconds: 500, lastReminderAt: day(4) },
        // The completed row had no attestation; the in-progress one's moves over.
        moveAttestationId: "k-att",
      },
    ]);
    expect(mergeCounts(plan).courses).toBe(1);
  });

  test("a tie keeps the kept account's progress and its own attestation", () => {
    const plan = planUserMerge(
      side("keep", { courseProgress: [progress({ id: "k-cp", attestationId: "k-att" })] }),
      side("dup", { courseProgress: [progress({ id: "d-cp", attestationId: "d-att" })] }),
    );
    expect(plan.courseProgress.conflicts[0]).toMatchObject({
      winner: "keep",
      winnerId: "k-cp",
      loserId: "d-cp",
      moveAttestationId: null,
    });
    expect(mergeCounts(plan).courses).toBe(0);
  });

  test("combines lesson progress both had, keeping the most watched", () => {
    const lesson = {
      lessonId: "l1",
      playedSeconds: 10,
      maxPositionSeconds: 20,
      percentComplete: 40,
      completed: false,
    };
    const plan = planUserMerge(
      side("keep", {
        lessonProgress: [
          { id: "k1", ...lesson },
          { id: "k2", ...lesson, lessonId: "l2", playedSeconds: 99, completed: true },
        ],
      }),
      side("dup", {
        lessonProgress: [
          { id: "d1", ...lesson, playedSeconds: 30, maxPositionSeconds: 5, completed: true },
          { id: "d2", ...lesson, lessonId: "l2", playedSeconds: 1 },
        ],
      }),
    );
    expect(plan.lessonProgress.move).toEqual([]);
    expect(plan.lessonProgress.conflicts).toEqual([
      {
        keepId: "k1",
        dropId: "d1",
        update: { playedSeconds: 30, maxPositionSeconds: 20, percentComplete: 40, completed: true },
      },
      // The kept row already has the best of both.
      { keepId: "k2", dropId: "d2", update: null },
    ]);
  });

  test("keeps the kept account's credit for a round both were credited in", () => {
    const plan = planUserMerge(
      side("keep", { trainingCredits: [{ id: "k-tc", roundId: "r1", roundName: "Round 1" }] }),
      side("dup", {
        trainingCredits: [
          { id: "d-tc1", roundId: "r1", roundName: "Round 1" },
          { id: "d-tc2", roundId: "r2", roundName: "Round 2" },
        ],
      }),
    );
    expect(plan.trainingCredits).toEqual({
      move: ["d-tc2"],
      drop: [{ id: "d-tc1", roundId: "r1", roundName: "Round 1" }],
    });
  });

  test("drops leader scopes the kept account already has (normalised)", () => {
    const plan = planUserMerge(
      side("keep", {
        leaderScopes: [{ id: "k-ls", level: "AREA", district: "74", division: "D", area: "01" }],
      }),
      side("dup", {
        leaderScopes: [
          { id: "d-ls1", level: "AREA", district: "074", division: "d", area: "1" },
          { id: "d-ls2", level: "DIVISION", district: "74", division: "D", area: null },
        ],
      }),
    );
    expect(plan.leaderScopes).toEqual({ move: ["d-ls2"], drop: ["d-ls1"] });
  });
});

describe("mergeSummary", () => {
  test("names the removed account and what happened", () => {
    const plan = planUserMerge(
      side("keep", {
        courseProgress: [progress({ id: "k-cp" })],
        trainingCredits: [{ id: "k-tc", roundId: "r1", roundName: "Round 1" }],
      }),
      side("dup", {
        courseProgress: [progress({ id: "d-cp", status: "COMPLETED" })],
        trainingCredits: [{ id: "d-tc", roundId: "r1", roundName: "Round 1" }],
        completions: 1,
      }),
    );
    expect(mergeSummary({ keep: side("keep").user, duplicate: side("dup").user, plan })).toBe(
      "Merged Ann Dup <dup@example.test>, member #PN-2 into Ann Keep <keep@example.test>, member #PN-1 and removed the duplicate account. Moved 1 completion, 1 course progress, 0 lesson progresses, 0 quiz attempts, 0 training credits, 0 leader scopes, 0 uploads. Also kept the more advanced progress in 1 course both had; dropped the duplicate's 1 training credit for “Round 1” (already credited).",
    );
  });

  test("mergeConfirmed wants the duplicate's email", () => {
    const duplicate = { email: "Dup@Example.test" };
    expect(mergeConfirmed(" dup@example.test ", duplicate)).toBe(true);
    expect(mergeConfirmed("keep@example.test", duplicate)).toBe(false);
    expect(mergeConfirmed("", duplicate)).toBe(false);
  });
});
