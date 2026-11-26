"use client";

import type { LessonMediaType } from "@prisma/client";

import { normalizeMediaDuration } from "@/lib/course-editing";
import { parseVimeoId, parseYouTubeId } from "@/lib/lesson-media";
import { isSafeUrl } from "@/lib/safe-url";

export type DetectResult = { ok: true; seconds: number } | { ok: false; error: string };

const TIMEOUT_MS = 15_000;

/**
 * Reads a video's length so the lesson duration can be filled in:
 * - Vimeo: the server asks Vimeo's oEmbed endpoint (/api/admin/media/duration);
 * - YouTube: a hidden player from the IFrame API reports getDuration() (no API key needed);
 * - MP4: a hidden <video preload="metadata"> reads the file's header.
 * A failure comes back with a reason; the admin then types the duration.
 */
export function detectDuration(mediaType: LessonMediaType, value: string): Promise<DetectResult> {
  switch (mediaType) {
    case "VIMEO":
      return detectVimeo(value);
    case "YOUTUBE":
      return detectYouTube(value);
    case "LOCAL":
      return detectVideoFile(value);
  }
}

async function detectVimeo(value: string): Promise<DetectResult> {
  if (!parseVimeoId(value)) return { ok: false, error: "That isn't a Vimeo video link or ID." };
  try {
    const response = await fetch(
      `/api/admin/media/duration?vimeo=${encodeURIComponent(value.trim())}`,
    );
    const data = await response.json().catch(() => ({}));
    const seconds = normalizeMediaDuration(data?.durationSeconds);
    if (response.ok && seconds) return { ok: true, seconds };
    return { ok: false, error: data?.error ?? "Vimeo didn't give this video's length." };
  } catch {
    return { ok: false, error: "The server couldn't be reached to ask Vimeo." };
  }
}

function detectVideoFile(value: string): Promise<DetectResult> {
  const src = value.trim();
  if (!isSafeUrl(src)) {
    return Promise.resolve({
      ok: false,
      error: "Enter the video as a path starting with / or an https:// link first.",
    });
  }

  return new Promise((resolve) => {
    const video = document.createElement("video");
    let done = false;
    const finish = (result: DetectResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      resolve(result);
    };
    const timer = setTimeout(
      () => finish({ ok: false, error: "The video file took too long to answer." }),
      TIMEOUT_MS,
    );
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => {
      const seconds = normalizeMediaDuration(video.duration);
      finish(
        seconds
          ? { ok: true, seconds }
          : { ok: false, error: "The video file doesn't say how long it is." },
      );
    };
    video.onerror = () =>
      finish({
        ok: false,
        error:
          "The video file couldn't be opened: check the address, and that it's an MP4 this site may load.",
      });
    video.src = src;
  });
}

/** The parts of the YouTube IFrame Player API used here. */
type YTPlayer = { getDuration(): number; destroy(): void };
type YTNamespace = {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      width?: number;
      height?: number;
      playerVars?: Record<string, number | string>;
      events?: { onReady?: () => void; onError?: (event: { data: number }) => void };
    },
  ) => YTPlayer;
};
type YouTubeWindow = Window & { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void };

let apiPromise: Promise<YTNamespace> | null = null;

/** Loads https://www.youtube.com/iframe_api once (the lesson player may already have). */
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

const YOUTUBE_ERRORS: Record<number, string> = {
  2: "YouTube says that isn't a valid video ID.",
  5: "YouTube's player couldn't play this video.",
  100: "YouTube can't find this video: it may be private or removed.",
  101: "The video's owner doesn't allow it to be embedded, so learners couldn't watch it here.",
  150: "The video's owner doesn't allow it to be embedded, so learners couldn't watch it here.",
};

async function detectYouTube(value: string): Promise<DetectResult> {
  const videoId = parseYouTubeId(value);
  if (!videoId) return { ok: false, error: "That isn't a YouTube video link or ID." };

  let YT: YTNamespace;
  try {
    YT = await loadYouTubeApi();
  } catch {
    return {
      ok: false,
      error: "The YouTube player couldn't load (it may be blocked on this network).",
    };
  }

  return new Promise((resolve) => {
    // Off-screen rather than display:none, which some browsers don't load.
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText =
      "position:fixed;left:-10000px;top:0;width:320px;height:180px;overflow:hidden;pointer-events:none;";
    const mount = document.createElement("div");
    host.appendChild(mount);
    document.body.appendChild(host);

    let player: YTPlayer | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let done = false;
    const finish = (result: DetectResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (poll) clearInterval(poll);
      try {
        player?.destroy();
      } catch {
        // Already gone.
      }
      host.remove();
      resolve(result);
    };
    const timer = setTimeout(
      () => finish({ ok: false, error: "YouTube took too long to report the video's length." }),
      TIMEOUT_MS,
    );

    player = new YT.Player(mount, {
      videoId,
      width: 320,
      height: 180,
      playerVars: { autoplay: 0, controls: 0, mute: 1, playsinline: 1, rel: 0 },
      events: {
        // getDuration() can be 0 for a moment after the player is ready.
        onReady: () => {
          const read = () => {
            const seconds = normalizeMediaDuration(player?.getDuration());
            if (seconds) finish({ ok: true, seconds });
          };
          read();
          if (!done) poll = setInterval(read, 250);
        },
        onError: ({ data }) =>
          finish({
            ok: false,
            error: YOUTUBE_ERRORS[data] ?? `YouTube couldn't load the video (error ${data}).`,
          }),
      },
    });
  });
}
