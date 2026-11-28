import { describe, expect, test } from "bun:test";

import {
  courseVideoDataLabel,
  estimateVideoDataMb,
  formatDataSize,
  formatPlayerTime,
  posterPlayLabel,
  roundDataMb,
  STREAMING_MB_PER_MINUTE,
  videoDataLabel,
  videoDataShortLabel,
  videoLengthLabel,
  youtubePosterUrl,
} from "@/lib/video-data";

describe("estimateVideoDataMb", () => {
  test("streamed video: about 7.5 MB a minute", () => {
    expect(STREAMING_MB_PER_MINUTE).toBe(7.5);
    expect(estimateVideoDataMb(12 * 60, "VIMEO")).toBe(90);
    expect(estimateVideoDataMb(10 * 60, "YOUTUBE")).toBe(75);
  });

  test("an uploaded MP4 uses its file size when known", () => {
    expect(estimateVideoDataMb(600, "LOCAL", 123_000_000)).toBe(123);
    expect(estimateVideoDataMb(600, "LOCAL", null)).toBe(75);
    // The file size is only for LOCAL videos.
    expect(estimateVideoDataMb(600, "VIMEO", 5_000_000)).toBe(75);
  });

  test("unknown when there's no duration and no file size", () => {
    expect(estimateVideoDataMb(0, "VIMEO")).toBeNull();
    expect(estimateVideoDataMb(Number.NaN, "YOUTUBE")).toBeNull();
  });
});

describe("roundDataMb and formatDataSize", () => {
  test("round up to a figure worth saying", () => {
    expect(roundDataMb(0.2)).toBe(1);
    expect(roundDataMb(7.5)).toBe(8);
    expect(roundDataMb(90)).toBe(90);
    expect(roundDataMb(91)).toBe(95);
    expect(roundDataMb(123)).toBe(130);
    expect(roundDataMb(1234)).toBe(1300);
  });

  test("MB, or GB from 1000 MB", () => {
    expect(formatDataSize(90)).toBe("about 90 MB");
    expect(formatDataSize(1234)).toBe("about 1.3 GB");
    expect(formatDataSize(1000)).toBe("about 1 GB");
  });
});

describe("videoLengthLabel", () => {
  test("minutes rounded up, seconds for short videos", () => {
    expect(videoLengthLabel(12 * 60)).toBe("12 min video");
    expect(videoLengthLabel(12 * 60 + 1)).toBe("13 min video");
    expect(videoLengthLabel(45)).toBe("45 sec video");
    expect(videoLengthLabel(0)).toBeNull();
  });
});

describe("videoDataLabel", () => {
  test("length and data use", () => {
    expect(videoDataLabel({ type: "VIDEO", durationSeconds: 720, mediaType: "VIMEO" })).toBe(
      "12 min video · about 90 MB on mobile data",
    );
    expect(videoDataLabel({ durationSeconds: 600, mediaType: "LOCAL" }, 48_200_000)).toBe(
      "10 min video · about 50 MB on mobile data",
    );
  });

  test("nothing for other lesson types or an unknown duration", () => {
    expect(
      videoDataLabel({ type: "READING", durationSeconds: 720, mediaType: "VIMEO" }),
    ).toBeNull();
    expect(
      videoDataLabel({ type: "VIDEO", durationSeconds: 0, mediaType: "LOCAL" }, 1e7),
    ).toBeNull();
  });

  test("short form for the outline", () => {
    expect(videoDataShortLabel({ type: "VIDEO", durationSeconds: 720, mediaType: "YOUTUBE" })).toBe(
      "about 90 MB",
    );
    expect(videoDataShortLabel({ type: "QUIZ", durationSeconds: 720, mediaType: "YOUTUBE" })).toBe(
      null,
    );
    expect(videoDataShortLabel({ type: "VIDEO", durationSeconds: 0, mediaType: "YOUTUBE" })).toBe(
      null,
    );
  });
});

describe("courseVideoDataLabel", () => {
  test("sums the video lessons before rounding", () => {
    const lessons = [
      { id: "a", type: "VIDEO", durationSeconds: 60, mediaType: "VIMEO" as const },
      { id: "b", type: "VIDEO", durationSeconds: 60, mediaType: "YOUTUBE" as const },
      { id: "c", type: "READING", durationSeconds: 600, mediaType: "VIMEO" as const },
    ];
    // 7.5 + 7.5 = 15 MB, not 8 + 8.
    expect(courseVideoDataLabel(lessons)).toBe("about 15 MB of video");
  });

  test("uses uploaded file sizes", () => {
    const lessons = [{ id: "a", type: "VIDEO", durationSeconds: 600, mediaType: "LOCAL" as const }];
    expect(courseVideoDataLabel(lessons, { a: 3_200_000 })).toBe("about 4 MB of video");
  });

  test("null without any estimate", () => {
    expect(courseVideoDataLabel([])).toBeNull();
    expect(
      courseVideoDataLabel([
        { id: "a", type: "VIDEO", durationSeconds: 0, mediaType: "VIMEO" as const },
      ]),
    ).toBeNull();
  });
});

describe("formatPlayerTime and posterPlayLabel", () => {
  test("clock format", () => {
    expect(formatPlayerTime(0)).toBe("0:00");
    expect(formatPlayerTime(192.7)).toBe("3:12");
    expect(formatPlayerTime(3725)).toBe("1:02:05");
  });

  test("resume only when there's somewhere to resume", () => {
    expect(posterPlayLabel(0)).toBe("Play video");
    expect(posterPlayLabel(4)).toBe("Play video");
    expect(posterPlayLabel(192)).toBe("Resume from 3:12");
  });

  test("YouTube still URL", () => {
    expect(youtubePosterUrl("dQw4w9WgXcQ")).toBe(
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg",
    );
  });
});
