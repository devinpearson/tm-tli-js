"use client";

import { Play } from "lucide-react";

import { posterPlayLabel } from "@/lib/video-data";

type VideoPosterProps = {
  /** The lesson's title, for the button's accessible name. */
  title: string;
  /** "12 min video · about 90 MB on mobile data", when known. */
  dataLabel?: string | null;
  /** Where the learner left off, in seconds. */
  resumeAt: number;
  /** A still to show (YouTube's), or none for a plain poster. */
  imageUrl?: string | null;
  /** "YouTube" or "Vimeo": whose player loads. */
  source: string;
  onPlay: () => void;
};

/**
 * The still in front of a YouTube or Vimeo player (backlog 7.5): nothing from YouTube or Vimeo
 * downloads until the learner presses it, so opening a lesson on prepaid data costs nothing. The
 * player then loads and starts playing.
 */
export function VideoPoster({
  title,
  dataLabel,
  resumeAt,
  imageUrl,
  source,
  onPlay,
}: VideoPosterProps) {
  const playLabel = posterPlayLabel(resumeAt);
  return (
    <button
      type="button"
      onClick={onPlay}
      aria-label={`${playLabel}: ${title}`}
      className="group relative flex h-full w-full items-center justify-center overflow-hidden bg-black text-white focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      {imageUrl ? (
        // A 10 KB still from YouTube; next/image would only re-encode it.
        // biome-ignore lint/performance/noImgElement: see above
        <img
          src={imageUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-70"
          loading="lazy"
          decoding="async"
        />
      ) : null}
      <span className="relative flex size-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform group-hover:scale-105">
        <Play className="ml-1 size-7" aria-hidden fill="currentColor" />
      </span>
      <span className="absolute inset-x-0 bottom-0 bg-black/75 px-3 py-2 text-left text-xs leading-snug sm:text-sm">
        <span className="block font-medium">
          {playLabel}
          {dataLabel ? <span className="font-normal text-white/80"> · {dataLabel}</span> : null}
        </span>
        <span className="block text-white/80">
          Nothing downloads from {source} until you press play.
        </span>
      </span>
    </button>
  );
}
