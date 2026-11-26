import { describe, expect, test } from "bun:test";

import { getLessonPercent, isLessonComplete } from "./courses";
import { SEEK_BUFFER_SECONDS } from "./video-progress";
import {
  creditWatchTime,
  FIRST_REQUEST_CREDIT_SECONDS,
  MAX_CREDIT_PER_REQUEST_SECONDS,
} from "./watch-credit";

const start = new Date("2026-11-26T08:00:00Z");
const DURATION = 600;
const MIN_WATCH_PERCENT = 90;

function at(seconds: number): Date {
  return new Date(start.getTime() + seconds * 1000);
}

function percent(playedSeconds: number, durationSeconds = DURATION): number {
  return getLessonPercent({ durationSeconds } as Parameters<typeof getLessonPercent>[0], {
    playedSeconds,
  });
}

function complete(playedSeconds: number, durationSeconds = DURATION): boolean {
  return isLessonComplete(
    { durationSeconds } as Parameters<typeof isLessonComplete>[0],
    { playedSeconds, completed: false },
    MIN_WATCH_PERCENT,
  );
}

/**
 * Stands in for the database row and the route: applies each request to the stored progress and
 * keeps the credit clock the way the route does.
 */
function createServer(durationSeconds = DURATION) {
  let row: { playedSeconds: number; maxPositionSeconds: number; updatedAt: Date } | null = null;
  return {
    get row() {
      return row;
    },
    post(seconds: number, playedDelta: number, currentPosition: number) {
      const now = at(seconds);
      const result = creditWatchTime({
        previous: row,
        lastCreditAt: row?.updatedAt ?? null,
        playedDelta,
        currentPosition,
        durationSeconds,
        now,
      });
      row = {
        playedSeconds: result.playedSeconds,
        maxPositionSeconds: result.maxPositionSeconds,
        updatedAt: result.creditClock ?? row?.updatedAt ?? now,
      };
      return result;
    },
  };
}

/**
 * Stands in for use-video-progress: plays in real time, reports what it played since the last
 * report plus whatever the server said it hadn't credited yet.
 */
function createPlayer(server: ReturnType<typeof createServer>) {
  let pending = 0;
  let lastReportAt: number | null = null;
  let position = 0;
  return {
    /** Start (or resume) playing at wall-clock second `seconds`. */
    play(seconds: number) {
      lastReportAt = seconds;
    },
    /** Report at wall-clock second `seconds`; `latency` is how late the server sees it. */
    report(seconds: number, latency = 0) {
      if (lastReportAt !== null) {
        pending += seconds - lastReportAt;
        position += seconds - lastReportAt;
        lastReportAt = seconds;
      }
      const sent = Math.min(pending, MAX_CREDIT_PER_REQUEST_SECONDS);
      const result = server.post(seconds + latency, sent, position);
      pending = pending - sent + result.carryOverSeconds;
      return result;
    },
    pause(seconds: number, latency = 0) {
      const result = this.report(seconds, latency);
      lastReportAt = null;
      return result;
    },
  };
}

describe("creditWatchTime", () => {
  test("one request at the end position can't complete a lesson", () => {
    const result = creditWatchTime({
      previous: null,
      lastCreditAt: null,
      playedDelta: MAX_CREDIT_PER_REQUEST_SECONDS,
      currentPosition: DURATION,
      durationSeconds: DURATION,
      now: start,
    });

    expect(result.playedSeconds).toBe(FIRST_REQUEST_CREDIT_SECONDS);
    expect(result.maxPositionSeconds).toBe(FIRST_REQUEST_CREDIT_SECONDS + SEEK_BUFFER_SECONDS);
    expect(complete(result.playedSeconds)).toBe(false);
  });

  test("the end position adds nothing to a lesson already in progress", () => {
    const result = creditWatchTime({
      previous: { playedSeconds: 100, maxPositionSeconds: 100 },
      lastCreditAt: at(0),
      playedDelta: 0,
      currentPosition: DURATION,
      durationSeconds: DURATION,
      now: at(3),
    });

    expect(result.playedSeconds).toBe(100);
    expect(result.maxPositionSeconds).toBe(100 + SEEK_BUFFER_SECONDS);
  });

  test("a burst of maximum-delta requests can't outrun the clock", () => {
    const server = createServer();
    // 1,000 requests in 10 seconds, each claiming 30 seconds at the end of the video.
    for (let i = 0; i < 1000; i++) {
      server.post(i * 0.01, MAX_CREDIT_PER_REQUEST_SECONDS, DURATION);
    }

    expect(server.row?.playedSeconds).toBeLessThanOrEqual(10 + FIRST_REQUEST_CREDIT_SECONDS);
    expect(complete(server.row?.playedSeconds ?? 0)).toBe(false);
  });

  test("requests at any pace earn at most the time that has passed", () => {
    for (const gap of [0.2, 0.9, 1, 2.5, 7, 45]) {
      const server = createServer(0);
      let seconds = 0;
      for (let i = 0; i < 200; i++) {
        server.post(seconds, MAX_CREDIT_PER_REQUEST_SECONDS, 1_000_000);
        seconds += gap;
      }
      const lastRequestAt = seconds - gap;
      expect(server.row?.playedSeconds).toBeLessThanOrEqual(
        lastRequestAt + FIRST_REQUEST_CREDIT_SECONDS,
      );
    }
  });

  test("steady three-second flushes over the lesson reach the watch requirement", () => {
    const server = createServer();
    const player = createPlayer(server);
    player.play(0);
    // The hook's first timeupdate flushes straight away, then every three seconds.
    player.report(0.25);
    for (let seconds = 3.25; seconds < DURATION; seconds += 3) {
      player.report(seconds);
    }
    player.pause(DURATION);

    expect(percent(server.row?.playedSeconds ?? 0)).toBe(100);
    expect(server.row?.playedSeconds).toBeLessThanOrEqual(DURATION);
    expect(server.row?.maxPositionSeconds).toBe(DURATION);
    expect(complete(server.row?.playedSeconds ?? 0)).toBe(true);
  });

  test("late and early requests even out instead of losing credit", () => {
    const server = createServer();
    const player = createPlayer(server);
    // Deterministic jitter: requests reach the server between 0 and 0.9 seconds late.
    const latency = (i: number) => ((i * 7) % 10) / 10;
    player.play(0);
    let i = 0;
    for (let seconds = 0.25; seconds < DURATION; seconds += 3) {
      player.report(seconds, latency(i++));
    }
    player.pause(DURATION, 0.4);

    const played = server.row?.playedSeconds ?? 0;
    expect(played).toBeGreaterThanOrEqual(DURATION - 2);
    expect(played).toBeLessThanOrEqual(DURATION);
    expect(percent(played)).toBe(100);
  });

  test("fractions of a second aren't lost between requests", () => {
    const server = createServer();
    // 0.6s + 0.6s: neither is a whole second, together they are one.
    const first = server.post(10, 0, 0);
    expect(first.creditedSeconds).toBe(0);
    const second = server.post(10.6, 0.6, 0.6);
    expect(second.creditedSeconds).toBe(0);
    expect(second.carryOverSeconds).toBeCloseTo(0.6);
    const third = server.post(11.2, 1.2, 1.2);
    expect(third.creditedSeconds).toBe(1);
    expect(third.carryOverSeconds).toBeCloseTo(0.2);
  });

  test("a pause isn't credited: resuming later earns one request's worth at most", () => {
    const server = createServer();
    const player = createPlayer(server);
    player.play(0);
    player.report(0.25);
    for (let seconds = 3.25; seconds <= 60; seconds += 3) player.report(seconds);
    player.pause(60);
    const beforePause = server.row?.playedSeconds ?? 0;
    expect(beforePause).toBeGreaterThanOrEqual(59);
    expect(beforePause).toBeLessThanOrEqual(60);

    // An honest player resumes an hour later and reports three seconds.
    player.play(3660);
    player.report(3663);
    expect(server.row?.playedSeconds).toBeLessThanOrEqual(beforePause + 4);

    // A dishonest one claims the most it can after another hour away.
    const greedy = server.post(7300, MAX_CREDIT_PER_REQUEST_SECONDS, DURATION);
    expect(greedy.creditedSeconds).toBe(MAX_CREDIT_PER_REQUEST_SECONDS);
    // ...and the next one straight after gets nothing.
    expect(server.post(7300.1, MAX_CREDIT_PER_REQUEST_SECONDS, DURATION).creditedSeconds).toBe(0);
  });

  test("pause and resume still reaches 100%", () => {
    const server = createServer(120);
    const player = createPlayer(server);
    player.play(0);
    player.report(0.25);
    for (let seconds = 3.25; seconds < 50; seconds += 3) player.report(seconds);
    player.pause(50);
    // A flush while paused (tab hidden) claims nothing and must not disturb anything.
    expect(server.post(200, 0, 50).creditClock).toBeNull();
    player.play(500);
    for (let seconds = 500.25; seconds < 570; seconds += 3) player.report(seconds);
    player.pause(570);

    expect(server.row?.playedSeconds).toBeGreaterThanOrEqual(119);
    expect(percent(server.row?.playedSeconds ?? 0, 120)).toBe(100);
  });

  test("the position can't jump ahead of what was credited plus the seek buffer", () => {
    const result = creditWatchTime({
      previous: { playedSeconds: 40, maxPositionSeconds: 40 },
      lastCreditAt: at(0),
      playedDelta: 3,
      currentPosition: 500,
      durationSeconds: DURATION,
      now: at(3),
    });

    expect(result.playedSeconds).toBe(43);
    expect(result.maxPositionSeconds).toBe(40 + 3 + SEEK_BUFFER_SECONDS);
  });

  test("rewinding never lowers the furthest position", () => {
    const result = creditWatchTime({
      previous: { playedSeconds: 40, maxPositionSeconds: 300 },
      lastCreditAt: at(0),
      playedDelta: 3,
      currentPosition: 12.4,
      durationSeconds: DURATION,
      now: at(3),
    });

    expect(result.maxPositionSeconds).toBe(300);
  });

  test("watch time stops at the lesson's length and nothing is carried over", () => {
    const result = creditWatchTime({
      previous: { playedSeconds: 598, maxPositionSeconds: 598 },
      lastCreditAt: at(0),
      playedDelta: 10,
      currentPosition: 9999,
      durationSeconds: DURATION,
      now: at(10),
    });

    expect(result.playedSeconds).toBe(DURATION);
    expect(result.maxPositionSeconds).toBe(DURATION);
    expect(result.carryOverSeconds).toBe(0);
  });

  test("the last partial second of a lesson is credited once half of it is played", () => {
    // The trace from a real 10-second lesson: 9s stored, then a final flush 0.98s later.
    const previous = { playedSeconds: 9, maxPositionSeconds: 9 };
    const finish = creditWatchTime({
      previous,
      lastCreditAt: at(0),
      playedDelta: 0.98,
      currentPosition: 10,
      durationSeconds: 10,
      now: at(0.98),
    });
    expect(finish.playedSeconds).toBe(10);
    expect(finish.carryOverSeconds).toBe(0);

    const tooSoon = creditWatchTime({
      previous,
      lastCreditAt: at(0),
      playedDelta: 30,
      currentPosition: 10,
      durationSeconds: 10,
      now: at(0.2),
    });
    expect(tooSoon.playedSeconds).toBe(9);

    // Two seconds from the end is not "the last second": normal whole-second credit applies.
    const notLast = creditWatchTime({
      previous: { playedSeconds: 8, maxPositionSeconds: 8 },
      lastCreditAt: at(0),
      playedDelta: 0.98,
      currentPosition: 10,
      durationSeconds: 10,
      now: at(0.98),
    });
    expect(notLast.playedSeconds).toBe(8);
  });

  test("a clock that appears to run backwards credits nothing", () => {
    const result = creditWatchTime({
      previous: { playedSeconds: 40, maxPositionSeconds: 40 },
      lastCreditAt: at(10),
      playedDelta: 5,
      currentPosition: 45,
      durationSeconds: DURATION,
      now: at(5),
    });

    expect(result.creditedSeconds).toBe(0);
    expect(result.playedSeconds).toBe(40);
  });

  test("progress on another lesson uses up the same clock", () => {
    // The learner was credited on a different lesson a second ago; this lesson has no row yet.
    const result = creditWatchTime({
      previous: null,
      lastCreditAt: at(9),
      playedDelta: MAX_CREDIT_PER_REQUEST_SECONDS,
      currentPosition: 30,
      durationSeconds: DURATION,
      now: at(10),
    });

    expect(result.creditedSeconds).toBe(1);
  });
});
