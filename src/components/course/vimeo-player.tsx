"use client";

import Player from "@vimeo/player";
import { useEffect, useRef } from "react";
import { PlayerNotices } from "@/components/course/player-notices";
import { useVideoProgress } from "@/components/course/use-video-progress";
import { Progress } from "@/components/ui/progress";
import { SEEK_BUFFER_SECONDS } from "@/lib/video-progress";

type VimeoPlayerProps = {
  vimeoId: string;
  lessonId: string;
  durationSeconds: number;
  initialPosition: number;
  initialPlayedSeconds: number;
  initialMaxPosition: number;
  onProgressUpdate?: (percent: number) => void;
  /** False in an admin preview of an unpublished course; see useVideoProgress. */
  trackProgress?: boolean;
};

export function VimeoPlayer({
  vimeoId,
  lessonId,
  durationSeconds,
  initialPosition,
  initialPlayedSeconds,
  initialMaxPosition,
  onProgressUpdate,
  trackProgress = true,
}: VimeoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<Player | null>(null);
  const {
    percent,
    maxPositionRef,
    flushProgress,
    startTicking,
    stopTicking,
    recordTimeupdate,
    saveProblem,
  } = useVideoProgress({
    lessonId,
    durationSeconds,
    initialPlayedSeconds,
    initialMaxPosition,
    onProgressUpdate,
    trackProgress,
  });

  // maxPositionRef is a ref from useVideoProgress: read at seek time, never a reason to re-create the player.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!containerRef.current) return;

    const player = new Player(containerRef.current, {
      id: Number(vimeoId),
      responsive: true,
      title: false,
      byline: false,
      portrait: false,
      // Watch time is wall-clock time, so the video stays at normal speed.
      speed: false,
    });

    playerRef.current = player;

    player.ready().then(async () => {
      if (initialPosition > 0) {
        await player.setCurrentTime(initialPosition);
      }
    });

    player.on("playbackratechange", async (data) => {
      if (data.playbackRate !== undefined && data.playbackRate !== 1) {
        // Rejects when the video's owner doesn't allow speed changes; then there's nothing to undo.
        await player.setPlaybackRate(1).catch(() => {});
      }
    });

    player.on("play", startTicking);

    player.on("pause", async () => {
      const time = await player.getCurrentTime();
      await flushProgress(time, true);
      stopTicking();
    });

    player.on("timeupdate", async (data) => recordTimeupdate(data.seconds));

    player.on("seeked", async (data) => {
      const allowedMax = maxPositionRef.current + SEEK_BUFFER_SECONDS;
      if (data.seconds > allowedMax) {
        await player.setCurrentTime(maxPositionRef.current);
      }
    });

    player.on("ended", async () => {
      const time = await player.getCurrentTime();
      await flushProgress(time, true);
      stopTicking();
    });

    const handleVisibility = async () => {
      if (document.visibilityState === "hidden" && playerRef.current) {
        const time = await playerRef.current.getCurrentTime();
        await flushProgress(time, true);
      }
    };

    const handlePageHide = async () => {
      if (playerRef.current) {
        const time = await playerRef.current.getCurrentTime();
        await flushProgress(time, true);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
      player.destroy();
    };
  }, [flushProgress, initialPosition, recordTimeupdate, startTicking, stopTicking, vimeoId]);

  return (
    <div className="space-y-3">
      <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
        <div ref={containerRef} className="h-full w-full" />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Lesson progress</span>
          <span className="font-medium">{percent}%</span>
        </div>
        <Progress value={percent} />
      </div>
      <PlayerNotices saveProblem={saveProblem} />
      <p className="text-sm text-muted-foreground">
        Enable captions in the Vimeo player menu if available.
      </p>
    </div>
  );
}
