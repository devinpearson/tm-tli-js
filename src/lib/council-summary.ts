/**
 * The Division Director's summary for district council (backlog 9.3): one row per area, with the
 * Area Director and whether they're trained, clubs at the goal, clubs with no officers on TLI,
 * visits against the 75% Distinguished Area line, and the latest follow-up on the area's clubs, plus
 * a total. The leader page shows it as a table; "Copy for council" gives tab-separated text that
 * pastes into a spreadsheet or slide table, and the CSV has the same columns.
 *
 * Pure: the leader page and its CSV route load what goes in.
 */

import { nobodyOnTli } from "@/lib/club-sections";
import type { ClubStatusRow } from "@/lib/club-status";
import { type ClubVisitStatus, type VisitRound, visitsNeeded } from "@/lib/club-visits";
import { csvCell } from "@/lib/csv";
import type { RosterPosition, RosterStatus } from "@/lib/leader-roster";
import { areaKey } from "@/lib/leader-scopes";

export type AreaSummaryRow = {
  /** "C02"; "Total" for the total row. */
  key: string;
  /** Who holds the Area Director position on TLI ("Ayesha Khan"), or null when nobody does. */
  areaDirector: string | null;
  /** The position's roster state; null when unknown (the roster couldn't be loaded). */
  areaDirectorStatus: RosterStatus | null;
  clubs: number;
  atGoal: number;
  /** No club officer on TLI and nothing trained (club-sections' nobodyOnTli). */
  noOfficers: number;
  visited: number;
  /** Visit reports Distinguished Area needs (75% of the clubs, rounded up). */
  visitsNeeded: number;
  /** The latest note, reminder or visit on any of the area's clubs. */
  lastFollowUp: Date | null;
};

export type AreaSummary = { rows: AreaSummaryRow[]; total: AreaSummaryRow };

type ClubRow = Pick<
  ClubStatusRow,
  "clubNumber" | "division" | "area" | "meetsGoal" | "roles" | "trainedCount"
>;

/**
 * The summary for the areas in `areaKeys` (in that order), from every club row in scope. Area
 * Directors come from the roster's AREA positions; follow-ups are each club's latest entry.
 */
export function buildAreaSummary(input: {
  areaKeys: string[];
  rows: ClubRow[];
  visits: ReadonlyMap<string, Pick<ClubVisitStatus, "visitedOn">>;
  areaDirectors: Pick<RosterPosition, "kind" | "division" | "area" | "holders" | "status">[] | null;
  /** Each club's latest follow-up (note, reminder or visit), by club number. */
  followUps: ReadonlyMap<string, Date>;
}): AreaSummary {
  const directors = new Map(
    (input.areaDirectors ?? [])
      .filter((position) => position.kind === "AREA")
      .map((position) => [areaKey(position), position]),
  );
  const rows = input.areaKeys.map((key): AreaSummaryRow => {
    const clubs = input.rows.filter((row) => row.clubNumber && areaKey(row) === key);
    const director = directors.get(key);
    const followUps = clubs.flatMap((row) => {
      const at = row.clubNumber ? input.followUps.get(row.clubNumber) : undefined;
      return at ? [at.getTime()] : [];
    });
    return {
      key,
      areaDirector: director?.holders.map((holder) => holder.name).join(", ") || null,
      areaDirectorStatus: input.areaDirectors ? (director?.status ?? "not_on_tli") : null,
      clubs: clubs.length,
      atGoal: clubs.filter((row) => row.meetsGoal).length,
      noOfficers: clubs.filter(nobodyOnTli).length,
      visited: clubs.filter((row) => row.clubNumber && input.visits.has(row.clubNumber)).length,
      visitsNeeded: visitsNeeded(clubs.length),
      lastFollowUp: followUps.length ? new Date(Math.max(...followUps)) : null,
    };
  });
  const latest = rows.flatMap((row) => (row.lastFollowUp ? [row.lastFollowUp.getTime()] : []));
  const sum = (field: "clubs" | "atGoal" | "noOfficers" | "visited") =>
    rows.reduce((total, row) => total + row[field], 0);
  return {
    rows,
    total: {
      key: "Total",
      areaDirector: `${rows.filter((row) => row.areaDirectorStatus === "trained").length} of ${rows.length} trained`,
      areaDirectorStatus: null,
      clubs: sum("clubs"),
      atGoal: sum("atGoal"),
      noOfficers: sum("noOfficers"),
      visited: sum("visited"),
      // Distinguished Area is per area: the total is the areas' needs added up.
      visitsNeeded: rows.reduce((total, row) => total + row.visitsNeeded, 0),
      lastFollowUp: latest.length ? new Date(Math.max(...latest)) : null,
    },
  };
}

/** Each club's latest follow-up from its history (newest first), by club number. */
export function latestFollowUps(
  timelines: ReadonlyMap<string, readonly { at: string; happenedAt?: string }[]>,
): Map<string, Date> {
  const latest = new Map<string, Date>();
  for (const [clubNumber, entries] of timelines) {
    // A visit counts from the day it happened, not the day it was recorded.
    const times = entries
      .map((entry) => Date.parse(entry.happenedAt ?? entry.at))
      .filter((time) => !Number.isNaN(time));
    if (times.length) latest.set(clubNumber, new Date(Math.max(...times)));
  }
  return latest;
}

/** "2 of 5 (40%, 4 needed)", or "4 of 5 (80%, enough)". */
export function visitsCell(
  row: Pick<AreaSummaryRow, "visited" | "clubs" | "visitsNeeded">,
): string {
  if (row.clubs === 0) return "–";
  const percent = Math.round((row.visited / row.clubs) * 100);
  const need = row.visited >= row.visitsNeeded ? "enough" : `${row.visitsNeeded} needed`;
  return `${row.visited} of ${row.clubs} (${percent}%, ${need})`;
}

/** "Ayesha Khan (trained)", "Thabo Mokoena (not started)", "Nobody on TLI". */
export function areaDirectorCell(row: Pick<AreaSummaryRow, "areaDirector" | "areaDirectorStatus">) {
  if (row.areaDirectorStatus === null) return row.areaDirector ?? "–";
  if (!row.areaDirector) return "Nobody on TLI";
  const status = {
    trained: "trained",
    in_progress: "training in progress",
    not_started: "not started",
    no_courses: "no course yet",
    not_on_tli: "not on TLI",
  }[row.areaDirectorStatus];
  return `${row.areaDirector} (${status})`;
}

/** "26 Nov" in the district's time zone, or "None". */
export function followUpCell(when: Date | null, timeZone: string): string {
  if (!when) return "None";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone }).format(
    when,
  );
}

const HEADERS = [
  "Area",
  "Area Director",
  "Clubs",
  "At goal 9",
  "No officers on TLI",
  "Visited",
  "Last follow-up",
];

function cells(row: AreaSummaryRow, timeZone: string, total: boolean): string[] {
  return [
    total ? "Total" : `Area ${row.key}`,
    areaDirectorCell(row),
    String(row.clubs),
    String(row.atGoal),
    String(row.noOfficers),
    visitsCell(row),
    followUpCell(row.lastFollowUp, timeZone),
  ];
}

/**
 * Tab-separated, with a title line: pastes into a spreadsheet or a slide table as rows and
 * columns. "Division C · Round 2 · First-round visits 2026–27".
 */
export function areaSummaryText(summary: AreaSummary, title: string, timeZone: string): string {
  return [
    title,
    HEADERS.join("\t"),
    ...summary.rows.map((row) => cells(row, timeZone, false).join("\t")),
    cells(summary.total, timeZone, true).join("\t"),
  ].join("\n");
}

/** The same as CSV, with the round and visit round as the first columns. */
export function areaSummaryCsv(
  summary: AreaSummary,
  context: { roundName: string; visitRoundName: string | null; timeZone: string },
): string {
  const headers = ["Round", "Visit round", ...HEADERS];
  const line = (row: AreaSummaryRow, total: boolean) =>
    [context.roundName, context.visitRoundName ?? "", ...cells(row, context.timeZone, total)]
      .map(csvCell)
      .join(",");
  return [
    headers.map(csvCell).join(","),
    ...summary.rows.map((row) => line(row, false)),
    line(summary.total, true),
  ].join("\r\n");
}

/**
 * "Reports due 30 November · 2 days left" while the visit round is open; "Reports were due 30
 * November" once it has ended; null before it starts. `today` is "YYYY-MM-DD".
 */
export function visitDueText(
  round: Pick<VisitRound, "startsOn" | "endsOn">,
  today: string,
): string | null {
  if (today < round.startsOn) return null;
  const end = new Date(`${round.endsOn}T00:00:00Z`);
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(end);
  if (today > round.endsOn) return `Reports were due ${day}`;
  const left = Math.round((end.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) + 1;
  return `Reports due ${day} · ${left <= 1 ? "last day today" : `${left} days left`}`;
}
