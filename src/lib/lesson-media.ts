import type { LessonMediaType } from "@prisma/client";

/** The lesson column that holds each media type's video reference. */
export type MediaField = "vimeoId" | "youtubeId" | "videoUrl";

type MediaSource = {
  field: MediaField;
  /** Option text in the source picker. */
  name: string;
  /** Label for the input that holds the video reference. */
  inputLabel: string;
  placeholder: string;
  hint: string;
};

export const MEDIA_SOURCES: Record<LessonMediaType, MediaSource> = {
  VIMEO: {
    field: "vimeoId",
    name: "Vimeo",
    inputLabel: "Vimeo link or video ID",
    placeholder: "https://vimeo.com/123456789 or 123456789",
    hint: "Paste the video's Vimeo link, or the number at the end of it: for vimeo.com/123456789 enter 123456789. The video must allow embedding.",
  },
  YOUTUBE: {
    field: "youtubeId",
    name: "YouTube",
    inputLabel: "YouTube link or video ID",
    placeholder: "https://www.youtube.com/watch?v=… or video ID",
    hint: "Paste the video's YouTube link (watch, youtu.be or Shorts) or its 11-character ID. The video must be public or unlisted, with embedding allowed.",
  },
  LOCAL: {
    field: "videoUrl",
    name: "Video file (MP4)",
    inputLabel: "Video URL",
    placeholder: "/videos/lesson.mp4 or direct URL",
    hint: "An MP4 placed in public/videos/ (enter /videos/name.mp4) or a direct https:// link to an .mp4 file.",
  },
};

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

/**
 * Reads the 11-character video ID from a YouTube link or a bare ID.
 * Returns null when the input isn't a YouTube video.
 */
export function parseYouTubeId(input: string): string | null {
  const value = input.trim();
  if (YOUTUBE_ID.test(value)) return value;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  let candidate: string | null = null;
  if (host === "youtu.be" || host === "www.youtu.be") {
    candidate = url.pathname.split("/")[1] ?? null;
  } else if (YOUTUBE_HOSTS.has(host)) {
    const [first, second] = url.pathname.split("/").filter(Boolean);
    if (first === "watch") candidate = url.searchParams.get("v");
    else if (first && ["embed", "shorts", "live", "v"].includes(first)) candidate = second ?? null;
  }

  return candidate && YOUTUBE_ID.test(candidate) ? candidate : null;
}

const VIMEO_ID = /^\d{1,12}$/;
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);

/**
 * Reads the numeric video ID from a Vimeo link (vimeo.com/123, player.vimeo.com/video/123,
 * vimeo.com/channels/staffpicks/123) or a bare ID. Returns null when the input isn't one.
 */
export function parseVimeoId(input: string): string | null {
  const value = input.trim();
  if (VIMEO_ID.test(value)) return value;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (!VIMEO_HOSTS.has(url.hostname.toLowerCase())) return null;

  // The video ID is the first all-digits part of the path.
  const candidate = url.pathname.split("/").find((part) => VIMEO_ID.test(part));
  return candidate ?? null;
}

/** The video reference for the lesson's current media type, or "" when it's missing. */
export function mediaValue(lesson: {
  mediaType: LessonMediaType;
  vimeoId: string | null;
  youtubeId: string | null;
  videoUrl: string | null;
}): string {
  return lesson[MEDIA_SOURCES[lesson.mediaType].field] ?? "";
}
