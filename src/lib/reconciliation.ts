/**
 * Reconciling TLI's officer-training counts with Toastmasters' official record, per round.
 *
 * - The club sheet: one row per club with the roles TLI counts as trained, split into online
 *   (at least one person in the role finished an officer-training course) and in person (only
 *   training credits), the total, Toastmasters' own count for the matching period, the
 *   difference, the date Toastmasters' count is from and a one-line reason for a difference
 *   (explainOfficialDifference in src/lib/official-count.ts).
 * - The people sheet: one row per trained club officer, with member number and how they were
 *   trained, so the district can submit them to Toastmasters.
 *
 * Built from the Clubs report's rows (buildClubStatus), so the numbers are the same everywhere.
 */

import { type ClubStatusRow, officialDifference, trainedRoleCounts } from "@/lib/club-status";
import { csvDocument } from "@/lib/csv";
import {
  DEFAULT_TIME_ZONE,
  localDateKey,
  TRAINING_METHOD_LABELS,
  trainingMethod,
} from "@/lib/training-rounds";

export type ReconciliationStatus = "matches" | "tli_higher" | "toastmasters_higher" | "unknown";

export const RECONCILIATION_STATUS_LABELS: Record<ReconciliationStatus, string> = {
  matches: "Matches",
  tli_higher: "TLI higher — tell Toastmasters",
  toastmasters_higher: "Toastmasters higher",
  unknown: "No Toastmasters count",
};

export type ReconciliationRow = {
  clubNumber: string;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  trainedOnline: number;
  trainedInPerson: number;
  total: number;
  official: number | null;
  /** The date Toastmasters' count is from ("2026-11-25"); null when unknown. */
  officialAsOf: string | null;
  /** TLI total minus Toastmasters' count; null when Toastmasters' count isn't known. */
  difference: number | null;
  status: ReconciliationStatus;
  /** Why the counts differ, in one line; null when they match or Toastmasters' isn't known. */
  reason: string | null;
};

export function reconciliationStatus(total: number, official: number | null): ReconciliationStatus {
  if (official === null) return "unknown";
  if (total === official) return "matches";
  return total > official ? "tli_higher" : "toastmasters_higher";
}

/** One row per club (the "No club given" bucket is left out), in the report's order. */
export function buildReconciliation(
  rows: ClubStatusRow[],
  options: { now?: Date; timeZone?: string } = {},
): ReconciliationRow[] {
  return rows.flatMap((row) => {
    if (!row.clubNumber) return [];
    const counts = trainedRoleCounts(row);
    const official = row.officialTrained;
    return [
      {
        clubNumber: row.clubNumber,
        clubName: row.clubName,
        district: row.district,
        division: row.division,
        area: row.area,
        trainedOnline: counts.online,
        trainedInPerson: counts.inPerson,
        total: counts.total,
        official,
        officialAsOf: official === null ? null : (row.officialAsOf ?? null),
        difference: official === null ? null : counts.total - official,
        status: reconciliationStatus(counts.total, official),
        reason: officialDifference(row, { audience: "admin", ...options })?.text ?? null,
      },
    ];
  });
}

export function summarizeReconciliation(rows: ReconciliationRow[]) {
  const count = (status: ReconciliationStatus) =>
    rows.filter((row) => row.status === status).length;
  return {
    clubs: rows.length,
    matches: count("matches"),
    tliHigher: count("tli_higher"),
    toastmastersHigher: count("toastmasters_higher"),
    unknown: count("unknown"),
  };
}

export const RECONCILIATION_HEADERS = [
  "Round",
  "Club number",
  "Club name",
  "District",
  "Division",
  "Area",
  "TLI trained online",
  "TLI trained in person",
  "TLI total",
  "Toastmasters count",
  "Toastmasters as of",
  "Difference",
  "Status",
  "Reason",
] as const;

/**
 * The club sheet as a CSV document (with BOM and CRLF line ends). "Difference" is how many apart
 * the counts are, without a sign (csvCell would neutralise "-2" as text); "Status" says which is
 * higher and "Reason" why. "Toastmasters as of" is the report date of Toastmasters' count.
 */
export function reconciliationCsv(
  rows: ClubStatusRow[],
  roundName: string,
  options: { now?: Date; timeZone?: string } = {},
): string {
  return csvDocument(
    RECONCILIATION_HEADERS,
    buildReconciliation(rows, options).map((row) => [
      roundName,
      row.clubNumber,
      row.clubName,
      row.district,
      row.division,
      row.area,
      row.trainedOnline,
      row.trainedInPerson,
      row.total,
      row.official,
      row.officialAsOf,
      row.difference === null ? null : Math.abs(row.difference),
      RECONCILIATION_STATUS_LABELS[row.status],
      row.reason,
    ]),
  );
}

export const RECONCILIATION_PEOPLE_HEADERS = [
  "Round",
  "Club number",
  "Club name",
  "District",
  "Division",
  "Area",
  "Officer role",
  "Member number",
  "Name",
  "Method",
  "Date",
  "Online courses",
  "In-person reason",
] as const;

/**
 * The people sheet: every trained club officer, role order within each club. The date is their
 * latest completion or credit in the round (a credit's training day when given), in `timeZone`.
 */
export function reconciliationPeopleCsv(
  rows: ClubStatusRow[],
  roundName: string,
  timeZone: string = DEFAULT_TIME_ZONE,
): string {
  const lines = rows.flatMap((row) => {
    if (!row.clubNumber) return [];
    return row.roles.flatMap((role) =>
      role.trained.map((person) => [
        roundName,
        row.clubNumber,
        row.clubName,
        row.district,
        row.division,
        row.area,
        role.role,
        person.memberNumber,
        person.name,
        TRAINING_METHOD_LABELS[trainingMethod(person)],
        localDateKey(person.lastCompletedAt, timeZone),
        person.courses.join("; "),
        (person.inPerson ?? []).join("; "),
      ]),
    );
  });
  return csvDocument(RECONCILIATION_PEOPLE_HEADERS, lines);
}
