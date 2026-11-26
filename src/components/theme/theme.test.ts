import { describe, expect, test } from "bun:test";

import { parsePreference, resolveTheme, THEME_STORAGE_KEY, themeInitScript } from "./theme";

describe("theme preference", () => {
  test("anything but light or dark means follow the system", () => {
    expect(parsePreference("light")).toBe("light");
    expect(parsePreference("dark")).toBe("dark");
    expect(parsePreference("system")).toBe("system");
    expect(parsePreference(null)).toBe("system");
    expect(parsePreference("purple")).toBe("system");
  });

  test("system follows the device; a choice overrides it", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  test("the pre-paint script reads the same key and guards storage", () => {
    expect(themeInitScript).toContain(JSON.stringify(THEME_STORAGE_KEY));
    expect(themeInitScript).toContain("try{");
  });
});
