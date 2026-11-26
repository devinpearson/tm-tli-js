"use client";

import { useEffect, useRef } from "react";
import videojs from "video.js";

import { PlayerNotices } from "@/components/course/player-notices";
import { useVideoProgress } from "@/components/course/use-video-progress";
import { Progress } from "@/components/ui/progress";
import { SEEK_BUFFER_SECONDS } from "@/lib/video-progress";

type LocalVideoPlayerProps = {
  videoUrl: string;
  lessonId: string;
  durationSeconds: number;
  initialPosition: number;
  initialPlayedSeconds: number;
  initialMaxPosition: number;
  onProgressUpdate?: (percent: number) => void;
  /** False in an admin preview of an unpublished course; see useVideoProgress. */
  trackProgress?: boolean;
};

export function LocalVideoPlayer({
  videoUrl,
  lessonId,
  durationSeconds,
  initialPosition,
  initialPlayedSeconds,
  initialMaxPosition,
  onProgressUpdate,
  trackProgress = true,
}: LocalVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const videoEl = document.createElement("video");
    videoEl.className = "video-js vjs-big-play-centered h-full w-full";
    videoEl.setAttribute("playsinline", "");
    container.appendChild(videoEl);

    const player = videojs(videoEl, {
      controls: true,
      fluid: true,
      preload: "metadata",
      responsive: true,
      playsinline: true,
      sources: [{ src: videoUrl, type: "video/mp4" }],
    });

    player.ready(() => {
      if (initialPosition > 0) {
        void player.currentTime(initialPosition);
      }
    });

    // Watch time is wall-clock time, so the video stays at normal speed: no speed menu (no
    // `playbackRates` option above), and a rate set any other way is put back.
    player.on("ratechange", () => {
      if (player.playbackRate() !== 1) player.playbackRate(1);
    });

    player.on("play", startTicking);
    player.on("pause", async () => {
      await flushProgress(player.currentTime() ?? 0, true);
      stopTicking();
    });
    player.on("timeupdate", async () => {
      await recordTimeupdate(player.currentTime() ?? 0);
    });
    player.on("seeking", async () => {
      if ((player.currentTime() ?? 0) > maxPositionRef.current + SEEK_BUFFER_SECONDS) {
        player.currentTime(maxPositionRef.current);
      }
    });
    player.on("ended", async () => {
      await flushProgress(player.currentTime() ?? 0, true);
      stopTicking();
    });

    const handleVisibility = async () => {
      if (document.visibilityState === "hidden") {
        await flushProgress(player.currentTime() ?? 0, true);
      }
    };

    const handlePageHide = async () => {
      await flushProgress(player.currentTime() ?? 0, true);
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
      if (!player.isDisposed()) {
        player.dispose();
      }
      container.replaceChildren();
    };
  }, [
    flushProgress,
    initialPosition,
    maxPositionRef,
    recordTimeupdate,
    startTicking,
    stopTicking,
    videoUrl,
  ]);

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl bg-black">
        <div data-vjs-player className="aspect-video w-full">
          <div ref={containerRef} className="h-full w-full" />
        </div>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Lesson progress</span>
          <span className="font-medium">{percent}%</span>
        </div>
        <Progress value={percent} />
      </div>
      <PlayerNotices saveProblem={saveProblem} />
    </div>
  );
}
