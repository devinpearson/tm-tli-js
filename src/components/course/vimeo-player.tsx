"use client";

import type Player from "@vimeo/player";
import { useEffect, useRef, useState } from "react";
import { PlayerNotices } from "@/components/course/player-notices";
import { useVideoProgress } from "@/components/course/use-video-progress";
import { VideoPoster } from "@/components/course/video-poster";
import { Progress } from "@/components/ui/progress";
import { SEEK_BUFFER_SECONDS } from "@/lib/video-progress";

type VimeoPlayerProps = {
  vimeoId: string;
  /** The lesson's title, for the play button. */
  title: string;
  /** "12 min video · about 90 MB on mobile data", shown on the still. */
  dataLabel?: string | null;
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

export function VimeoPlayer({
  vimeoId,
  title,
  dataLabel,
  lessonId,
  durationSeconds,
  initialPosition,
  initialPlayedSeconds,
  initialMaxPosition,
  onProgressUpdate,
  initialCompleted = false,
  initialCourseCompleted = false,
  trackProgress = true,
}: VimeoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<Player | null>(null);
  // Nothing loads from Vimeo (nor its player library) until the learner presses play on the still
  // (backlog 7.5).
  const [started, setStarted] = useState(false);
  const [loadError, setLoadError] = useState(false);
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

  // maxPositionRef is a ref from useVideoProgress: read at seek time, never a reason to re-create the player.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const container = containerRef.current;
    if (!started || !container) return;

    let cancelled = false;
    let player: Player | null = null;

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

    import("@vimeo/player")
      .then(({ default: VimeoSdk }) => {
        if (cancelled) return;
        // autoplay is a Vimeo embed option the package's types leave out.
        const options = {
          id: Number(vimeoId),
          responsive: true,
          title: false,
          byline: false,
          portrait: false,
          // They pressed play on the still, so start playing.
          autoplay: true,
          // Watch time is wall-clock time, so the video stays at normal speed.
          speed: false,
        } as ConstructorParameters<typeof VimeoSdk>[1];
        player = new VimeoSdk(container, options);
        playerRef.current = player;
        attach(player);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });

    function attach(player: Player) {
      player.ready().then(async () => {
        if (startAt > 0) {
          await player.setCurrentTime(startAt);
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
    }

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
      void player?.destroy();
      playerRef.current = null;
    };
  }, [flushProgress, recordTimeupdate, startAt, started, startTicking, stopTicking, vimeoId]);

  return (
    <div className="space-y-3">
      <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
        {loadError ? (
          <p className="p-4 text-sm text-white">
            The Vimeo player couldn't load. Check your connection, or whether Vimeo is blocked on
            this network, and reload the page.
          </p>
        ) : started ? (
          <div ref={containerRef} className="h-full w-full" />
        ) : (
          <VideoPoster
            title={title}
            dataLabel={dataLabel}
            resumeAt={startAt}
            source="Vimeo"
            onPlay={() => setStarted(true)}
          />
        )}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Lesson progress</span>
          <span className="font-medium">{percent}%</span>
        </div>
        <Progress value={percent} aria-label="Lesson progress" />
      </div>
      <PlayerNotices saveProblem={saveProblem} justCompleted={justCompleted} />
      <p className="text-sm text-muted-foreground">
        Enable captions in the Vimeo player menu if available.
      </p>
    </div>
  );
}
