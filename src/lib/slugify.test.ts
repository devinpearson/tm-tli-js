import { describe, expect, test } from "bun:test";

import { slugify } from "./slugify";

describe("slugify", () => {
  test("lowercases and joins words with hyphens", () => {
    expect(slugify("Club Officer Essentials")).toBe("club-officer-essentials");
  });

  test("collapses punctuation and trims stray hyphens", () => {
    expect(slugify("  VP Education: Pathways & You!  ")).toBe("vp-education-pathways-you");
  });

  test("returns an empty string when nothing is left", () => {
    expect(slugify("!!!")).toBe("");
  });
});
