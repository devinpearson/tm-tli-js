/**
 * A video lesson's length and roughly how much mobile data watching it uses (backlog 6.9), for
 * learners on prepaid mobile data: "12 min video · about 90 MB on mobile data".
 *
 * Assumptions, kept on the generous side so nobody runs out of data part-way:
 * - Vimeo and YouTube stream adaptively. On a phone they usually settle around 480p, which is
 *   about 1 Mbps, so about 7.5 MB a minute (STREAMING_MB_PER_MINUTE). Higher quality uses more,
 *   which is why the hint points at the player's quality setting.
 * - An uploaded MP4 (LOCAL) is one file at one quality: watching it all downloads the whole file,
 *   so its size (Upload.sizeBytes) is the answer when we know it. A linked MP4 we didn't store
 *   falls back to the streaming estimate.
 * - Estimates are rounded up, and nothing is shown when the duration isn't known.
 *
 * Pure and client-safe (the lesson outline uses it); loadVideoFileBytes in src/lib/queries.ts
 * reads the upload sizes.
 */

import type { LessonMediaType } from "@prisma/client";

/** About 1 Mbps (adaptive streaming at ~480p): 1,000,000 bits × 60 s ÷ 8 = 7.5 MB a minute. */
export const STREAMING_MB_PER_MINUTE = 7.5;

/** Bytes in a megabyte as phone data plans count them (decimal). */
const BYTES_PER_MB = 1_000_000;

/** The hint under a video for people on mobile data. */
export const MOBILE_DATA_HINT = "On mobile data? Choose a lower quality in the player's settings.";

/**
 * Roughly how many MB watching the whole video uses, or null when we can't say (no duration and
 * no file size). `fileBytes` is the stored upload's size for LOCAL videos, when known.
 */
export function estimateVideoDataMb(
  durationSeconds: number,
  mediaType: LessonMediaType,
  fileBytes?: number | null,
): number | null {
  if (mediaType === "LOCAL" && fileBytes && fileBytes > 0) return fileBytes / BYTES_PER_MB;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  return (durationSeconds / 60) * STREAMING_MB_PER_MINUTE;
}

/**
 * Rounded up to a figure worth saying: whole MB under 10, then the next 5 MB under 100, then the
 * next 10 MB; from 1 GB, the next tenth of a GB.
 */
export function roundDataMb(mb: number): number {
  if (mb <= 0) return 0;
  if (mb < 10) return Math.max(1, Math.ceil(mb));
  if (mb < 100) return Math.ceil(mb / 5) * 5;
  if (mb < 1000) return Math.ceil(mb / 10) * 10;
  return Math.ceil(mb / 100) * 100;
}

/** "about 90 MB", "about 1.2 GB". */
export function formatDataSize(mb: number): string {
  const rounded = roundDataMb(mb);
  if (rounded >= 1000) {
    const gb = rounded / 1000;
    return `about ${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  return `about ${rounded} MB`;
}

/** "12 min video" (minutes rounded up), "45 sec video", or null when the length isn't known. */
export function videoLengthLabel(durationSeconds: number): string | null {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  if (durationSeconds < 60) return `${Math.round(durationSeconds)} sec video`;
  return `${Math.ceil(durationSeconds / 60)} min video`;
}

type VideoLesson = { type?: string; durationSeconds: number; mediaType: LessonMediaType };

/**
 * "12 min video · about 90 MB on mobile data" for a video lesson, or null when it isn't a video
 * or its duration isn't known.
 */
export function videoDataLabel(lesson: VideoLesson, fileBytes?: number | null): string | null {
  if (lesson.type && lesson.type !== "VIDEO") return null;
  const length = videoLengthLabel(lesson.durationSeconds);
  if (!length) return null;
  const mb = estimateVideoDataMb(lesson.durationSeconds, lesson.mediaType, fileBytes);
  return mb === null ? length : `${length} · ${formatDataSize(mb)} on mobile data`;
}

/** The short form for the lesson outline: "about 90 MB", or null. */
export function videoDataShortLabel(lesson: VideoLesson, fileBytes?: number | null): string | null {
  if (lesson.type && lesson.type !== "VIDEO") return null;
  if (!videoLengthLabel(lesson.durationSeconds)) return null;
  const mb = estimateVideoDataMb(lesson.durationSeconds, lesson.mediaType, fileBytes);
  return mb === null ? null : formatDataSize(mb);
}

/**
 * The course page's total (backlog 7.5): "about 40 MB of video" across its video lessons, or null
 * when no video lesson has an estimate. Summed before rounding, so it isn't inflated.
 */
export function courseVideoDataLabel(
  lessons: (VideoLesson & { id: string })[],
  fileBytes: Record<string, number> = {},
): string | null {
  let total = 0;
  let any = false;
  for (const lesson of lessons) {
    if (lesson.type && lesson.type !== "VIDEO") continue;
    const mb = estimateVideoDataMb(lesson.durationSeconds, lesson.mediaType, fileBytes[lesson.id]);
    if (mb === null) continue;
    total += mb;
    any = true;
  }
  return any ? `${formatDataSize(total)} of video` : null;
}

/** "3:12" or "1:02:05", for "Resume from 3:12" on the video's still. */
export function formatPlayerTime(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/**
 * What the still in front of a YouTube or Vimeo player says before anything is downloaded:
 * "Resume from 3:12" when there's somewhere to resume (a few seconds in doesn't count), else
 * "Play video".
 */
export function posterPlayLabel(resumeAtSeconds: number): string {
  return resumeAtSeconds >= 5 ? `Resume from ${formatPlayerTime(resumeAtSeconds)}` : "Play video";
}

/**
 * YouTube's small still (320×180, about 10 KB), allowed by the site's img-src. Vimeo's needs an
 * oEmbed lookup, so its poster is plain.
 */
export function youtubePosterUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/mqdefault.jpg`;
}
