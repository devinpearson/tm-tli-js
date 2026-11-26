import { FLUSH_INTERVAL_MS, SEEK_BUFFER_SECONDS } from "./video-progress";

/**
 * Watch credit: how much of what the browser reports is believed.
 *
 * The players report `playedDelta` (seconds they say were played since the last report) and
 * `currentPosition`. Neither is trusted on its own. The rule is that credit can't outrun the
 * server's clock:
 *
 * 1. A request is credited at most the wall-clock time since the learner's last credit
 *    (`lastCreditAt`, the newest `LessonProgress.updatedAt` across all of their lessons, so several
 *    tabs can't earn in parallel), never more than MAX_CREDIT_PER_REQUEST_SECONDS. A long pause
 *    therefore buys one request's worth of credit at most, not the paused time.
 * 2. The very first request a learner ever makes has no clock to measure against, so it gets a
 *    one-off FIRST_REQUEST_CREDIT_SECONDS. That is the only allowance: there is deliberately no
 *    per-request allowance, because any fixed amount per request can be multiplied by sending
 *    more requests.
 * 3. `playedSeconds` is stored in whole seconds. The fraction that was earned but can't be stored
 *    is kept by winding the credit clock back by that fraction (always under a second), and the
 *    response tells the player how much wasn't credited (`carryOverSeconds`) so it can send it
 *    again. Late or early requests therefore even out instead of losing time.
 * 4. Reaching the end of the video proves nothing: position never adds watch time. The one
 *    rounding concession: when under a second of the lesson is left, half a second of
 *    clock-backed time completes it, because fractions of a second can't be stored.
 * 5. `maxPositionSeconds` (how far the learner may seek) moves forward by at most the credited
 *    seconds plus the seek buffer per request.
 *
 * Summed over any number of requests: credited seconds <= time since the first request +
 * FIRST_REQUEST_CREDIT_SECONDS.
 */

/** Most seconds one request can be credited. Matches the largest `playedDelta` the API accepts. */
export const MAX_CREDIT_PER_REQUEST_SECONDS = 30;

/** One-off credit for a learner's first ever progress request: one flush interval plus 2 seconds. */
export const FIRST_REQUEST_CREDIT_SECONDS = FLUSH_INTERVAL_MS / 1000 + 2;

/** Clock-backed seconds needed to be credited the last, partial second of a lesson. */
export const FINAL_SECOND_MIN_EARNED = 0.5;

export type WatchCreditInput = {
  /** This lesson's stored progress, or null when the learner hasn't started it. */
  previous: { playedSeconds: number; maxPositionSeconds: number } | null;
  /** When the learner was last credited on any lesson; null if they have no progress at all. */
  lastCreditAt: Date | null;
  /** Seconds the player says were played since its last accepted report. */
  playedDelta: number;
  /** Where the player says the playhead is, in seconds. */
  currentPosition: number;
  /** Lesson length in seconds; 0 means unknown (no cap on watch time or position). */
  durationSeconds: number;
  now: Date;
};

export type WatchCreditResult = {
  playedSeconds: number;
  maxPositionSeconds: number;
  /** Whole seconds added by this request. */
  creditedSeconds: number;
  /** Reported seconds that weren't credited and are worth sending again; 0 once the lesson is full. */
  carryOverSeconds: number;
  /**
   * What to store as `LessonProgress.updatedAt`, which doubles as the credit clock. Null means
   * leave the stored value alone (nothing was claimed, so no clock time was used).
   */
  creditClock: Date | null;
};

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function creditWatchTime(input: WatchCreditInput): WatchCreditResult {
  const { previous, lastCreditAt, durationSeconds, now } = input;
  const playedDelta = finiteOrZero(input.playedDelta);
  const currentPosition = finiteOrZero(input.currentPosition);
  const previousPlayed = previous?.playedSeconds ?? 0;
  const previousMax = previous?.maxPositionSeconds ?? 0;
  const hasDuration = durationSeconds > 0;

  const clockBudget = lastCreditAt
    ? Math.max(0, (now.getTime() - lastCreditAt.getTime()) / 1000)
    : FIRST_REQUEST_CREDIT_SECONDS;
  const earned = Math.min(playedDelta, clockBudget, MAX_CREDIT_PER_REQUEST_SECONDS);
  const room = hasDuration
    ? Math.max(0, durationSeconds - previousPlayed)
    : Number.POSITIVE_INFINITY;
  // Only whole seconds are stored, so the last fraction of a lesson would otherwise never be
  // credited and a short lesson could never reach 100%. Once less than a second is left, at least
  // half a second of clock-backed time finishes it. The most this gives away is under a second
  // per lesson.
  const lessonFull = earned >= room || (room <= 1 && earned >= FINAL_SECOND_MIN_EARNED);

  // The epsilon keeps 2.9999999 (floating-point sums of 0.25s ticks) from being stored as 2.
  const creditedSeconds = lessonFull ? room : Math.floor(earned + 1e-6);
  const uncreditedFraction = lessonFull ? 0 : Math.max(0, earned - creditedSeconds);
  const carryOverSeconds = lessonFull ? 0 : Math.max(0, playedDelta - creditedSeconds);

  const positionCap = hasDuration ? durationSeconds : Number.POSITIVE_INFINITY;
  const maxPositionSeconds = Math.max(
    previousMax,
    Math.floor(
      Math.min(currentPosition, positionCap, previousMax + creditedSeconds + SEEK_BUFFER_SECONDS),
    ),
  );

  // A report that claims nothing (a flush while paused) must not use up clock time, or it would
  // take credit away from whatever is really playing. With no row yet there is no clock to keep.
  const creditClock =
    playedDelta === 0 && previous ? null : new Date(now.getTime() - uncreditedFraction * 1000);

  return {
    playedSeconds: previousPlayed + creditedSeconds,
    maxPositionSeconds,
    creditedSeconds,
    carryOverSeconds,
    creditClock,
  };
}
