import { describe, expect, test } from "bun:test";

import { toastmastersYear } from "./toastmasters-year";

describe("toastmastersYear", () => {
  test("runs July to June", () => {
    expect(toastmastersYear(new Date(2026, 10, 26))).toBe("2026-2027");
    expect(toastmastersYear(new Date(2026, 6, 1))).toBe("2026-2027");
    expect(toastmastersYear(new Date(2026, 5, 30))).toBe("2025-2026");
    expect(toastmastersYear(new Date(2027, 0, 15))).toBe("2026-2027");
  });
});
