"use client";

import { useEffect, useRef, useState } from "react";
import videojs from "video.js";

import { PlayerNotices } from "@/components/course/player-notices";
import { useVideoProgress } from "@/components/course/use-video-progress";
import { Progress } from "@/components/ui/progress";
import { SEEK_BUFFER_SECONDS } from "@/lib/video-progress";

type LocalVideoPlayerProps = {
  videoUrl: string;
  /** A WebVTT file on this site (usually an upload), shown as captions, on by default. */
  captionsUrl?: string | null;
  lessonId: string;
  durationSeconds: number;
  initialPosition: number;
  initialPlayedSeconds: number;
  initialMaxPosition: number;
  onProgressUpdate?: (percent: number) => void;
  /** Whether the lesson (and the course) already counted as complete; see useVideoProgress. */
  initialCompleted?: boolean;
  initialCourseCompleted?: boolean;
  /** False in an admin preview of an unpublished course; see useVideoProgress. */
  trackProgress?: boolean;
};

export function LocalVideoPlayer({
  videoUrl,
  captionsUrl = null,
  lessonId,
  durationSeconds,
  initialPosition,
  initialPlayedSeconds,
  initialMaxPosition,
  onProgressUpdate,
  initialCompleted = false,
  initialCourseCompleted = false,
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
    justCompleted,
  } = useVideoProgress({
    lessonId,
    durationSeconds,
    initialPlayedSeconds,
    initialMaxPosition,
    onProgressUpdate,
    initialCompleted,
    initialCourseCompleted,
    trackProgress,
  });
  // Where playback starts, as first rendered: a refresh of the page's data (when the lesson is
  // completed) mustn't re-create the player and jump back.
  const [startAt] = useState(initialPosition);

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
      // Captions (WebVTT): same-origin, so the request carries the session cookie that
      // /uploads/<name> needs. Learners can turn them off with the CC button.
      tracks: captionsUrl
        ? [{ kind: "captions", src: captionsUrl, srclang: "en", label: "English", default: true }]
        : [],
    });

    player.ready(() => {
      if (startAt > 0) {
        void player.currentTime(startAt);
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
    maxPositionRef,
    recordTimeupdate,
    startAt,
    startTicking,
    stopTicking,
    videoUrl,
    captionsUrl,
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
        <Progress value={percent} aria-label="Lesson progress" />
      </div>
      <PlayerNotices saveProblem={saveProblem} justCompleted={justCompleted} />
    </div>
  );
}
