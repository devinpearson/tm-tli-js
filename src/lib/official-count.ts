/**
 * Making Toastmasters' own officer-training count readable next to TLI's: when its figures are
 * from ("Toastmasters, as of 25 Nov"), whether they're old, and a one-line reason when the two
 * counts differ.
 *
 * Toastmasters' count is the club's officers-trained figure for the training period that matches
 * the round (officialTrainedCount in src/lib/club-status.ts); `asOf` is the report date the
 * reports API gives for it (`insights.as_of`, parsed by parseAsOf in src/lib/clubs.ts).
 *
 * Pure: no database or network, so it is unit-tested on its own.
 */

import { DEFAULT_TIME_ZONE, localDateKey } from "@/lib/training-rounds";

/** Toastmasters' figures older than this many days get a warning. */
export const OFFICIAL_STALE_AFTER_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

function dayNumber(key: string): number {
  return Math.round(Date.parse(`${key}T00:00:00Z`) / DAY_MS);
}

/** The oldest of several report dates (one per district), or null when none is known. */
export function oldestAsOf(values: (string | null | undefined)[]): string | null {
  const known = values.filter((value): value is string => Boolean(value)).sort();
  return known[0] ?? null;
}

/** Whole days between the report date and today in `timeZone` (0 for today, never negative). */
export function officialAgeDays(
  asOf: string,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): number {
  return Math.max(0, dayNumber(localDateKey(now, timeZone)) - dayNumber(asOf));
}

/** "25 Nov", with the year when it isn't this year ("25 Nov 2025"). */
export function formatAsOf(
  asOf: string,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const date = new Date(`${asOf}T00:00:00Z`);
  const sameYear = localDateKey(now, timeZone).slice(0, 4) === asOf.slice(0, 4);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(date);
}

/** "Toastmasters, as of 25 Nov", or plain "Toastmasters" when the date isn't known. */
export function officialAsOfLabel(
  asOf: string | null | undefined,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  return asOf ? `Toastmasters, as of ${formatAsOf(asOf, now, timeZone)}` : "Toastmasters";
}

/**
 * "Toastmasters' figures are 5 days old" once they're older than OFFICIAL_STALE_AFTER_DAYS;
 * null while they're recent or the date isn't known.
 */
export function officialStaleNote(
  asOf: string | null | undefined,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): string | null {
  if (!asOf) return null;
  const days = officialAgeDays(asOf, now, timeZone);
  return days > OFFICIAL_STALE_AFTER_DAYS ? `Toastmasters' figures are ${days} days old` : null;
}

/** "Toastmasters says 3", with the date when known: "Toastmasters says 3 (as of 25 Nov)". */
export function officialCountLabel(
  official: number,
  asOf: string | null | undefined,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  return asOf
    ? `Toastmasters says ${official} (as of ${formatAsOf(asOf, now, timeZone)})`
    : `Toastmasters says ${official}`;
}

export type OfficialDifferenceKind =
  /** TLI higher, and the extra roles were trained on or after Toastmasters' report date. */
  | "trained_after_update"
  /** TLI higher otherwise: the district hasn't reported them to Toastmasters yet. */
  | "not_reported"
  /** Toastmasters higher: officers trained outside TLI (in person, elsewhere, earlier). */
  | "trained_elsewhere";

export type OfficialDifference = { kind: OfficialDifferenceKind; text: string };

/**
 * Why TLI's and Toastmasters' counts differ, in one short line, or null when they agree or
 * Toastmasters' count isn't known.
 *
 * - `tliTrained`: roles TLI counts as trained this round (online and in person).
 * - `trainedAt`: when each of those roles was trained (one date per role).
 * - `asOf`: Toastmasters' report date ("2026-11-25"); null when unknown.
 * - `audience`: admins can credit training on TLI; leaders can't, so they get a plainer line.
 *
 * When TLI is higher and the roles trained on or after `asOf` cover the whole difference, it's
 * Toastmasters lagging; otherwise they haven't been reported yet.
 */
export function explainOfficialDifference(input: {
  tliTrained: number;
  official: number | null;
  asOf: string | null | undefined;
  trainedAt: Date[];
  audience: "admin" | "leader";
  now?: Date;
  timeZone?: string;
}): OfficialDifference | null {
  const { tliTrained, official, asOf, audience } = input;
  const timeZone = input.timeZone ?? DEFAULT_TIME_ZONE;
  if (official === null || official === tliTrained) return null;

  if (official > tliTrained) {
    return {
      kind: "trained_elsewhere",
      text:
        audience === "admin"
          ? "Trained elsewhere (in person or before TLI) — credit them on TLI"
          : "Some officers trained outside TLI",
    };
  }

  if (asOf) {
    const sinceUpdate = input.trainedAt.filter(
      (date) => localDateKey(date, timeZone) >= asOf,
    ).length;
    if (sinceUpdate > 0 && tliTrained - sinceUpdate <= official) {
      return {
        kind: "trained_after_update",
        text: `Trained on TLI after Toastmasters' last update (${formatAsOf(asOf, input.now, timeZone)})`,
      };
    }
  }
  return { kind: "not_reported", text: "Not yet reported to Toastmasters" };
}
