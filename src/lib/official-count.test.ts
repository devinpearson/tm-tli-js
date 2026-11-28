import { describe, expect, test } from "bun:test";

import {
  explainOfficialDifference,
  formatAsOf,
  OFFICIAL_STALE_AFTER_DAYS,
  officialAgeDays,
  officialAsOfLabel,
  officialCountLabel,
  officialStaleNote,
  oldestAsOf,
} from "./official-count";

const JOBURG = "Africa/Johannesburg";
// 27 Nov 2026, 23:30 in Johannesburg (21:30 UTC).
const now = new Date("2026-11-27T21:30:00Z");

describe("report date wording", () => {
  test("formats the date short, with the year only when it isn't this year", () => {
    expect(formatAsOf("2026-11-25", now, JOBURG)).toBe("25 Nov");
    expect(formatAsOf("2025-06-30", now, JOBURG)).toBe("30 Jun 2025");
    expect(officialAsOfLabel("2026-11-25", now, JOBURG)).toBe("Toastmasters, as of 25 Nov");
    expect(officialAsOfLabel(null, now, JOBURG)).toBe("Toastmasters");
    expect(officialCountLabel(3, "2026-11-25", now, JOBURG)).toBe(
      "Toastmasters says 3 (as of 25 Nov)",
    );
    expect(officialCountLabel(3, null, now, JOBURG)).toBe("Toastmasters says 3");
  });

  test("the year follows the district's time zone", () => {
    // 31 Dec 23:30 UTC is already 1 Jan 2027 in Johannesburg.
    const newYear = new Date("2026-12-31T23:30:00Z");
    expect(formatAsOf("2026-12-30", newYear, "UTC")).toBe("30 Dec");
    expect(formatAsOf("2026-12-30", newYear, JOBURG)).toBe("30 Dec 2026");
  });

  test("oldestAsOf picks the earliest known date", () => {
    expect(oldestAsOf(["2026-11-27", null, "2026-11-25", undefined])).toBe("2026-11-25");
    expect(oldestAsOf([null, undefined])).toBeNull();
    expect(oldestAsOf([])).toBeNull();
  });
});

describe("staleness", () => {
  test("counts whole days to today in the district's time zone", () => {
    expect(officialAgeDays("2026-11-27", now, JOBURG)).toBe(0);
    expect(officialAgeDays("2026-11-22", now, JOBURG)).toBe(5);
    // 22:30 UTC on the 27th is the 28th in Johannesburg.
    expect(officialAgeDays("2026-11-27", new Date("2026-11-27T22:30:00Z"), JOBURG)).toBe(1);
    // A date in the future never gives a negative age.
    expect(officialAgeDays("2026-11-29", now, JOBURG)).toBe(0);
  });

  test("warns only once the figures are older than the threshold", () => {
    expect(OFFICIAL_STALE_AFTER_DAYS).toBe(3);
    expect(officialStaleNote("2026-11-24", now, JOBURG)).toBeNull();
    expect(officialStaleNote("2026-11-23", now, JOBURG)).toBe(
      "Toastmasters' figures are 4 days old",
    );
    expect(officialStaleNote(null, now, JOBURG)).toBeNull();
  });
});

describe("explainOfficialDifference", () => {
  const base = {
    asOf: "2026-11-25",
    trainedAt: [] as Date[],
    audience: "admin" as const,
    now,
    timeZone: JOBURG,
  };

  test("nothing when the counts agree or Toastmasters' isn't known", () => {
    expect(explainOfficialDifference({ ...base, tliTrained: 3, official: 3 })).toBeNull();
    expect(explainOfficialDifference({ ...base, tliTrained: 3, official: null })).toBeNull();
  });

  test("TLI higher, trained after Toastmasters' report date", () => {
    expect(
      explainOfficialDifference({
        ...base,
        tliTrained: 3,
        official: 2,
        trainedAt: [new Date("2026-11-01T10:00:00Z"), new Date("2026-11-01T10:00:00Z"), now],
      }),
    ).toEqual({
      kind: "trained_after_update",
      text: "Trained on TLI after Toastmasters' last update (25 Nov)",
    });
    // Trained on the report date itself may not be in it yet; the date is the district's.
    expect(
      explainOfficialDifference({
        ...base,
        tliTrained: 1,
        official: 0,
        trainedAt: [new Date("2026-11-24T22:30:00Z")],
      })?.kind,
    ).toBe("trained_after_update");
  });

  test("TLI higher by more than was trained since the update: not reported yet", () => {
    expect(
      explainOfficialDifference({
        ...base,
        tliTrained: 4,
        official: 1,
        trainedAt: [
          new Date("2026-11-01T10:00:00Z"),
          new Date("2026-11-02T10:00:00Z"),
          new Date("2026-11-03T10:00:00Z"),
          now,
        ],
      }),
    ).toEqual({ kind: "not_reported", text: "Not yet reported to Toastmasters" });
    expect(
      explainOfficialDifference({
        ...base,
        asOf: null,
        tliTrained: 1,
        official: 0,
        trainedAt: [now],
      })?.kind,
    ).toBe("not_reported");
  });

  test("Toastmasters higher: trained elsewhere, worded for who can act on it", () => {
    expect(explainOfficialDifference({ ...base, tliTrained: 1, official: 3 })?.text).toBe(
      "Trained elsewhere (in person or before TLI) — credit them on TLI",
    );
    expect(
      explainOfficialDifference({ ...base, audience: "leader", tliTrained: 1, official: 3 })?.text,
    ).toBe("Some officers trained outside TLI");
  });
});
