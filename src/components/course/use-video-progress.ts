"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { FLUSH_INTERVAL_MS } from "@/lib/video-progress";
import { MAX_CREDIT_PER_REQUEST_SECONDS } from "@/lib/watch-credit";

type UseVideoProgressOptions = {
  lessonId: string;
  durationSeconds: number;
  initialPlayedSeconds: number;
  initialMaxPosition: number;
  onProgressUpdate?: (percent: number) => void;
  /**
   * Whether the lesson already counted as complete when the page was rendered. When a save makes
   * it complete (or completes the course), the page's server data is refreshed once so the lesson
   * list, "Up next" and its lock catch up without a reload; ordinary saves don't refresh.
   */
  initialCompleted?: boolean;
  /** Whether the course was already completed when the page was rendered; see initialCompleted. */
  initialCourseCompleted?: boolean;
  /**
   * False in an admin's preview of an unpublished course: nothing is sent (the progress API
   * refuses drafts anyway) and seeking isn't limited.
   */
  trackProgress?: boolean;
};

/**
 * Why progress isn't being saved right now, if it isn't.
 * - `signedOut`: the session ended. Watch time is kept and saving resumes after signing in again.
 * - `locked`: the course enforces its order and this lesson isn't open yet.
 * - `unavailable`: the lesson or its course is gone or no longer published.
 */
export type SaveProblem = "signedOut" | "locked" | "unavailable";

/** While signed out, how often a save is tried again (the learner may sign in on another tab). */
const SIGNED_OUT_RETRY_MS = 30_000;
/** Longest wait between attempts after repeated server or network errors. */
const MAX_BACKOFF_MS = 30_000;
/** After playback stops, how many extra saves may be sent for watch time not yet credited. */
const MAX_TRAILING_SAVES = 2;

function toPercent(playedSeconds: number, durationSeconds: number): number {
  if (!durationSeconds) return 0;
  return Math.min(100, Math.round((playedSeconds / durationSeconds) * 100));
}

export function useVideoProgress({
  lessonId,
  durationSeconds,
  initialPlayedSeconds,
  initialMaxPosition,
  onProgressUpdate,
  initialCompleted = false,
  initialCourseCompleted = false,
  trackProgress = true,
}: UseVideoProgressOptions) {
  const router = useRouter();
  const completedRef = useRef(initialCompleted);
  const courseCompletedRef = useRef(initialCourseCompleted);
  const maxPositionRef = useRef(trackProgress ? initialMaxPosition : Number.POSITIVE_INFINITY);
  const playedSecondsRef = useRef(initialPlayedSeconds);
  const lastSentAtRef = useRef(0);
  const pendingDeltaRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const isPlayingRef = useRef(false);
  const saveQueueRef = useRef(Promise.resolve());
  const lastPositionRef = useRef(0);
  // Saving is over for this page view (locked or unavailable): nothing more is sent.
  const stoppedRef = useRef(false);
  const nextAttemptAtRef = useRef(0);
  const failureCountRef = useRef(0);
  const trailingSavesRef = useRef(0);
  const trailingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushRef = useRef<(currentPosition: number, force?: boolean) => Promise<void>>(
    async () => {},
  );

  const [percent, setPercent] = useState(() => toPercent(initialPlayedSeconds, durationSeconds));
  const [saveProblem, setSaveProblem] = useState<SaveProblem | null>(null);
  /** True once a save in this page view made the lesson complete (announced to screen readers). */
  const [justCompleted, setJustCompleted] = useState(false);

  const updateLocalPercent = useCallback(
    (playedSeconds: number) => {
      const nextPercent = toPercent(playedSeconds, durationSeconds);
      setPercent(nextPercent);
      onProgressUpdate?.(nextPercent);
    },
    [durationSeconds, onProgressUpdate],
  );

  const accumulateElapsed = useCallback(
    (maxDelta = 2) => {
      if (!isPlayingRef.current || !lastTickRef.current) return;

      const elapsed = (Date.now() - lastTickRef.current) / 1000;
      const playedDelta = Math.min(elapsed, maxDelta);
      if (playedDelta <= 0) return;

      pendingDeltaRef.current += playedDelta;
      playedSecondsRef.current = Math.min(durationSeconds, playedSecondsRef.current + playedDelta);
      updateLocalPercent(playedSecondsRef.current);
      lastTickRef.current = Date.now();
    },
    [durationSeconds, updateLocalPercent],
  );

  /**
   * Puts watch time that wasn't saved or credited back in the queue. The server never credits more
   * than MAX_CREDIT_PER_REQUEST_SECONDS at once or faster than the clock, so holding more than
   * that would never be paid out.
   */
  const keepForLater = useCallback((seconds: number) => {
    if (!(seconds > 0)) return;
    pendingDeltaRef.current = Math.min(
      MAX_CREDIT_PER_REQUEST_SECONDS,
      pendingDeltaRef.current + seconds,
    );
  }, []);

  const clearTrailingTimer = useCallback(() => {
    if (trailingTimerRef.current) clearTimeout(trailingTimerRef.current);
    trailingTimerRef.current = null;
  }, []);

  /**
   * Once playback has stopped no timeupdate will send what's still uncredited, so if whole
   * seconds are left, save once more when the server's clock has caught up with them.
   */
  const scheduleTrailingSave = useCallback(() => {
    if (
      isPlayingRef.current ||
      stoppedRef.current ||
      pendingDeltaRef.current < 1 ||
      trailingSavesRef.current >= MAX_TRAILING_SAVES ||
      trailingTimerRef.current
    ) {
      return;
    }
    trailingSavesRef.current += 1;
    trailingTimerRef.current = setTimeout(
      () => {
        trailingTimerRef.current = null;
        void flushRef.current(lastPositionRef.current, true);
      },
      (pendingDeltaRef.current + 0.3) * 1000,
    );
  }, []);

  const flushProgress = useCallback(
    async (currentPosition: number, force = false) => {
      if (!trackProgress) return;
      if (force) {
        accumulateElapsed(MAX_CREDIT_PER_REQUEST_SECONDS);
      }
      lastPositionRef.current = currentPosition;

      if (stoppedRef.current) {
        pendingDeltaRef.current = 0;
        return;
      }

      const now = Date.now();
      if (!force && now - lastSentAtRef.current < FLUSH_INTERVAL_MS) return;
      // Signed out or backing off after errors: keep accumulating, don't send yet.
      if (now < nextAttemptAtRef.current) return;

      const playedDelta = Math.min(pendingDeltaRef.current, MAX_CREDIT_PER_REQUEST_SECONDS);
      pendingDeltaRef.current -= playedDelta;
      lastSentAtRef.current = now;

      if (playedDelta === 0 && !force) return;

      const signedOut = () => {
        keepForLater(playedDelta);
        nextAttemptAtRef.current = Date.now() + SIGNED_OUT_RETRY_MS;
        setSaveProblem("signedOut");
      };

      const failed = () => {
        keepForLater(playedDelta);
        failureCountRef.current += 1;
        const backoff = Math.min(
          MAX_BACKOFF_MS,
          FLUSH_INTERVAL_MS * 2 ** (failureCountRef.current - 1),
        );
        nextAttemptAtRef.current = Date.now() + backoff;
      };

      const save = async () => {
        // An earlier save in the queue may have found out we're signed out, locked or failing.
        if (stoppedRef.current) return;
        if (Date.now() < nextAttemptAtRef.current) {
          keepForLater(playedDelta);
          return;
        }

        try {
          const response = await fetch("/api/progress", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              lessonId,
              playedDelta,
              currentPosition,
            }),
            // Lets the save on pagehide finish after the page has gone.
            keepalive: true,
          });

          // A redirect or an HTML answer means the request ended up at the login page.
          const isJson = response.headers.get("content-type")?.includes("application/json");
          if (response.status === 401 || response.redirected || (response.ok && !isJson)) {
            signedOut();
            return;
          }

          if (response.status === 403 || response.status === 404) {
            stoppedRef.current = true;
            pendingDeltaRef.current = 0;
            setSaveProblem(response.status === 403 ? "locked" : "unavailable");
            return;
          }

          // The server will never accept this payload, so sending it again can't help.
          if (response.status === 400) return;

          if (!response.ok) {
            failed();
            return;
          }

          const data = await response.json();
          failureCountRef.current = 0;
          nextAttemptAtRef.current = 0;
          setSaveProblem(null);

          // Watch time the server didn't credit yet (it arrived ahead of the clock, or was a
          // fraction of a second): send it again with the next save.
          if (typeof data.carryOverSeconds === "number") {
            keepForLater(data.carryOverSeconds);
          }

          maxPositionRef.current = data.lessonProgress.maxPositionSeconds;
          playedSecondsRef.current = data.lessonProgress.playedSeconds;
          const serverPercent = data.lessonProgress.percentComplete ?? 0;
          if (!Number.isNaN(serverPercent)) {
            setPercent(serverPercent);
            onProgressUpdate?.(serverPercent);
          }

          // The lesson (or the course) has just been completed: refresh the server data once.
          const lessonDone = data.lessonProgress.completed === true;
          const courseDone = !!data.courseProgress?.completedAt;
          if (
            (lessonDone && !completedRef.current) ||
            (courseDone && !courseCompletedRef.current)
          ) {
            if (lessonDone && !completedRef.current) setJustCompleted(true);
            completedRef.current ||= lessonDone;
            courseCompletedRef.current ||= courseDone;
            router.refresh();
          }
          scheduleTrailingSave();
        } catch {
          failed();
        }
      };

      saveQueueRef.current = saveQueueRef.current.then(save, save);
      await saveQueueRef.current;
    },
    [
      accumulateElapsed,
      keepForLater,
      lessonId,
      onProgressUpdate,
      router,
      scheduleTrailingSave,
      trackProgress,
    ],
  );

  useEffect(() => {
    flushRef.current = flushProgress;
  }, [flushProgress]);

  useEffect(() => clearTrailingTimer, [clearTrailingTimer]);

  const startTicking = useCallback(() => {
    isPlayingRef.current = true;
    lastTickRef.current = Date.now();
    trailingSavesRef.current = 0;
    clearTrailingTimer();
  }, [clearTrailingTimer]);

  const stopTicking = useCallback(() => {
    isPlayingRef.current = false;
    lastTickRef.current = null;
    scheduleTrailingSave();
  }, [scheduleTrailingSave]);

  const recordTimeupdate = useCallback(
    async (seconds: number) => {
      accumulateElapsed();
      await flushProgress(seconds);
    },
    [accumulateElapsed, flushProgress],
  );

  return {
    percent,
    maxPositionRef,
    flushProgress,
    startTicking,
    stopTicking,
    recordTimeupdate,
    saveProblem,
    signedOut: saveProblem === "signedOut",
    justCompleted,
  };
}
