"use client";

import { useCallback, useRef, useState } from "react";

import { FLUSH_INTERVAL_MS } from "@/lib/video-progress";

type UseVideoProgressOptions = {
  lessonId: string;
  durationSeconds: number;
  initialPlayedSeconds: number;
  initialMaxPosition: number;
  onProgressUpdate?: (percent: number) => void;
};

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
}: UseVideoProgressOptions) {
  const maxPositionRef = useRef(initialMaxPosition);
  const playedSecondsRef = useRef(initialPlayedSeconds);
  const lastSentAtRef = useRef(0);
  const pendingDeltaRef = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const isPlayingRef = useRef(false);
  const saveQueueRef = useRef(Promise.resolve());

  const [percent, setPercent] = useState(() => toPercent(initialPlayedSeconds, durationSeconds));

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

  const flushProgress = useCallback(
    async (currentPosition: number, force = false) => {
      if (force) {
        accumulateElapsed(30);
      }

      const now = Date.now();
      if (!force && now - lastSentAtRef.current < FLUSH_INTERVAL_MS) return;

      const playedDelta = pendingDeltaRef.current;
      pendingDeltaRef.current = 0;
      lastSentAtRef.current = now;

      if (playedDelta === 0 && !force) return;

      const save = async () => {
        try {
          const response = await fetch("/api/progress", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              lessonId,
              playedDelta,
              currentPosition,
            }),
          });

          if (!response.ok) {
            pendingDeltaRef.current += playedDelta;
            return;
          }

          const data = await response.json();
          maxPositionRef.current = data.lessonProgress.maxPositionSeconds;
          playedSecondsRef.current = data.lessonProgress.playedSeconds;
          const serverPercent = data.lessonProgress.percentComplete ?? 0;
          if (!Number.isNaN(serverPercent)) {
            setPercent(serverPercent);
            onProgressUpdate?.(serverPercent);
          }
        } catch {
          pendingDeltaRef.current += playedDelta;
        }
      };

      saveQueueRef.current = saveQueueRef.current.then(save, save);
      await saveQueueRef.current;
    },
    [accumulateElapsed, lessonId, onProgressUpdate],
  );

  const startTicking = useCallback(() => {
    isPlayingRef.current = true;
    lastTickRef.current = Date.now();
  }, []);

  const stopTicking = useCallback(() => {
    isPlayingRef.current = false;
    lastTickRef.current = null;
  }, []);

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
  };
}
