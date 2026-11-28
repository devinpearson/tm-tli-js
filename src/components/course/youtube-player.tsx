"use client";

import { useEffect, useRef, useState } from "react";
import { PlayerNotices } from "@/components/course/player-notices";
import { useVideoProgress } from "@/components/course/use-video-progress";
import { VideoPoster } from "@/components/course/video-poster";
import { Progress } from "@/components/ui/progress";
import { youtubePosterUrl } from "@/lib/video-data";
import { SEEK_BUFFER_SECONDS } from "@/lib/video-progress";

/** The parts of the YouTube IFrame Player API this component uses. */
type YTPlayer = {
  getCurrentTime(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setPlaybackRate(rate: number): void;
  destroy(): void;
};
type YTNamespace = {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
        onPlaybackRateChange?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayer;
  PlayerState: { ENDED: number; PLAYING: number; PAUSED: number };
};
type YouTubeWindow = Window & { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void };

let apiPromise: Promise<YTNamespace> | null = null;

/** Loads https://www.youtube.com/iframe_api once and resolves with window.YT. */
function loadYouTubeApi(): Promise<YTNamespace> {
  const win = window as YouTubeWindow;
  if (win.YT?.Player) return Promise.resolve(win.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const previous = win.onYouTubeIframeAPIReady;
    win.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (win.YT) resolve(win.YT);
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      apiPromise = null;
      reject(new Error("Could not load the YouTube player"));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

/** YouTube has no timeupdate event, so the position is polled while the video plays. */
const POLL_INTERVAL_MS = 500;

type YouTubePlayerProps = {
  youtubeId: string;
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

export function YouTubePlayer({
  youtubeId,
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
}: YouTubePlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const [loadError, setLoadError] = useState(false);
  // Nothing loads from YouTube until the learner presses play on the still (backlog 7.5).
  const [started, setStarted] = useState(false);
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

  // maxPositionRef is a ref from useVideoProgress: read while polling, never a reason to re-create
  // the player.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const container = containerRef.current;
    if (!started || !container) return;

    let cancelled = false;
    let poll: ReturnType<typeof setInterval> | null = null;
    // The API replaces the element it's given, so give it a child React doesn't manage.
    const mount = document.createElement("div");
    container.appendChild(mount);

    const stopPolling = () => {
      if (poll) clearInterval(poll);
      poll = null;
    };

    const currentTime = () => playerRef.current?.getCurrentTime() ?? 0;

    const checkPosition = () => {
      const player = playerRef.current;
      if (!player) return;
      const time = player.getCurrentTime();
      // Same rule as the other players: no skipping ahead past what's been watched.
      if (time > maxPositionRef.current + SEEK_BUFFER_SECONDS) {
        player.seekTo(maxPositionRef.current, true);
        return;
      }
      void recordTimeupdate(time);
    };

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        playerRef.current = new YT.Player(mount, {
          videoId: youtubeId,
          playerVars: {
            rel: 0,
            playsinline: 1,
            modestbranding: 1,
            // They pressed play on the still, so start playing.
            autoplay: 1,
            start: Math.floor(startAt),
          },
          events: {
            // Watch time is wall-clock time, so the video stays at normal speed. YouTube's speed
            // menu can't be hidden; a change is put straight back.
            onPlaybackRateChange: ({ data }) => {
              if (data !== 1) playerRef.current?.setPlaybackRate(1);
            },
            onStateChange: ({ data }) => {
              if (data === YT.PlayerState.PLAYING) {
                startTicking();
                stopPolling();
                poll = setInterval(checkPosition, POLL_INTERVAL_MS);
              } else if (data === YT.PlayerState.PAUSED || data === YT.PlayerState.ENDED) {
                stopPolling();
                void flushProgress(currentTime(), true);
                stopTicking();
              }
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });

    const flushIfPlayer = () => {
      if (playerRef.current) void flushProgress(currentTime(), true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flushIfPlayer();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", flushIfPlayer);

    return () => {
      cancelled = true;
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", flushIfPlayer);
      playerRef.current?.destroy();
      playerRef.current = null;
      mount.remove();
    };
  }, [flushProgress, recordTimeupdate, startAt, started, startTicking, stopTicking, youtubeId]);

  return (
    <div className="space-y-3">
      {started ? (
        <div
          ref={containerRef}
          className="aspect-video w-full overflow-hidden rounded-xl bg-black [&_iframe]:h-full [&_iframe]:w-full"
        >
          {loadError ? (
            <p className="p-4 text-sm text-white">
              The YouTube player couldn't load. Check your connection, or whether YouTube is blocked
              on this network, and reload the page.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
          <VideoPoster
            title={title}
            dataLabel={dataLabel}
            resumeAt={startAt}
            imageUrl={youtubePosterUrl(youtubeId)}
            source="YouTube"
            onPlay={() => setStarted(true)}
          />
        </div>
      )}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Lesson progress</span>
          <span className="font-medium">{percent}%</span>
        </div>
        <Progress value={percent} aria-label="Lesson progress" />
      </div>
      <PlayerNotices saveProblem={saveProblem} justCompleted={justCompleted} />
      <p className="text-sm text-muted-foreground">
        Turn on captions with the CC button in the YouTube player if available.
      </p>
    </div>
  );
}
