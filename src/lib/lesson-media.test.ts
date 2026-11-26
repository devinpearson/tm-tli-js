import { describe, expect, test } from "bun:test";

import { mediaValue, parseYouTubeId } from "./lesson-media";

describe("parseYouTubeId", () => {
  const id = "dQw4w9WgXcQ";

  test.each([
    id,
    ` ${id} `,
    `https://www.youtube.com/watch?v=${id}`,
    `https://www.youtube.com/watch?feature=share&v=${id}&t=42s`,
    `youtube.com/watch?v=${id}`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}`,
  ])("reads the ID from %s", (input) => {
    expect(parseYouTubeId(input)).toBe(id);
  });

  test.each([
    "",
    "not a video",
    "https://vimeo.com/123456789",
    "https://www.youtube.com/@toastmasters",
    "https://www.youtube.com/watch?v=short",
    "https://evil.example/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/playlist?list=PL123",
  ])("rejects %p", (input) => {
    expect(parseYouTubeId(input)).toBeNull();
  });
});

describe("mediaValue", () => {
  const lesson = { vimeoId: "123", youtubeId: "dQw4w9WgXcQ", videoUrl: "/videos/a.mp4" };

  test("returns the reference for the lesson's media type", () => {
    expect(mediaValue({ ...lesson, mediaType: "VIMEO" })).toBe("123");
    expect(mediaValue({ ...lesson, mediaType: "YOUTUBE" })).toBe("dQw4w9WgXcQ");
    expect(mediaValue({ ...lesson, mediaType: "LOCAL" })).toBe("/videos/a.mp4");
    expect(mediaValue({ ...lesson, youtubeId: null, mediaType: "YOUTUBE" })).toBe("");
  });
});
