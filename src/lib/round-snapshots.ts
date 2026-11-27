/**
 * Round results: an admin saves a training round's officer-training result ("Save round result"
 * on /admin/rounds), usually when the round ends, as a RoundSnapshot. The snapshot freezes the
 * Clubs report's rows (src/lib/club-status.ts) and its headline numbers, so the one-page summary
 * (/admin/rounds/[id]/summary) and its CSV stay as they were when profiles, courses or credits
 * change later. Several snapshots per round are allowed; the latest is the one shown.
 *
 * The stored JSON is versioned (`version: 1`) and read back through parseRoundSnapshot, which
 * refuses anything that isn't a known shape, so an old or damaged row never breaks the page.
 * Snapshots hold officers' names: admin-only, like the Clubs report.
 *
 * The building, parsing and summary rules are pure (round-snapshots.test.ts); the database
 * helpers at the end read and write.
 */

import { z } from "zod";

import { AUDIT_ACTIONS, findActor, personLabel, recordAudit } from "@/lib/audit";
import {
  type ClubStatusRow,
  loadClubStatus,
  type OfficialListState,
  outstandingOfficers,
  roleStatusLabel,
  trainedRoleCounts,
} from "@/lib/club-status";
import { csvDocument } from "@/lib/csv";
import {
  CLUB_OFFICER_ROLES,
  dateKey,
  getTimeZone,
  OFFICERS_TRAINED_GOAL,
  type RoundDates,
} from "@/lib/training-rounds";

export const ROUND_SNAPSHOT_VERSION = 1;

// --- The stored shape ------------------------------------------------------------------------

const roleSchema = z.object({
  role: z.string(),
  /** "trained", "in_progress", "registered" or "not_registered" (OfficerStatus) when taken. */
  status: z.string(),
  /** As the Clubs report showed it: "Trained (in person)", "Not registered", … */
  label: z.string(),
  /** Names of the people trained for the role this round. */
  trained: z.array(z.string()),
  /** Names of the people holding the role and not trained. */
  outstanding: z.array(z.string()),
});

const rowSchema = z.object({
  clubNumber: z.string(),
  clubName: z.string().nullable(),
  district: z.string().nullable(),
  division: z.string().nullable(),
  area: z.string().nullable(),
  clubStatus: z.string().nullable(),
  trainedCount: z.number().int().min(0),
  meetsGoal: z.boolean(),
  /** Roles trained in person only. */
  inPersonRoles: z.number().int().min(0),
  /** Toastmasters' own count for the period, when the reports API knew it. */
  officialTrained: z.number().int().nullable(),
  roles: z.array(roleSchema),
});

const summarySchema = z.object({
  clubs: z.number().int().min(0),
  clubsMeetingGoal: z.number().int().min(0),
  clubsAtRisk: z.number().int().min(0),
  clubsWithNoneTrained: z.number().int().min(0),
  /** Club officer roles trained across every club, split by how. */
  rolesTrained: z.object({
    online: z.number().int().min(0),
    inPerson: z.number().int().min(0),
    total: z.number().int().min(0),
  }),
});

export const roundSnapshotSchema = z.object({
  version: z.literal(ROUND_SNAPSHOT_VERSION),
  round: z.object({
    id: z.string(),
    name: z.string(),
    /** "YYYY-MM-DD", first and last day included. */
    startsOn: z.string(),
    endsOn: z.string(),
  }),
  takenAt: z.string(),
  timeZone: z.string(),
  /** "all": every club in the district(s) from the reports API; "tli": only clubs on TLI. */
  clubScope: z.enum(["all", "tli"]),
  goal: z.number().int().min(1),
  summary: summarySchema,
  rows: z.array(rowSchema),
});

export type RoundSnapshotData = z.infer<typeof roundSnapshotSchema>;
export type SnapshotRow = z.infer<typeof rowSchema>;

/** The stored JSON as a snapshot, or null when it isn't one this version understands. */
export function parseRoundSnapshot(value: unknown): RoundSnapshotData | null {
  const parsed = roundSnapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// --- Building --------------------------------------------------------------------------------

function snapshotRow(row: ClubStatusRow & { clubNumber: string }): SnapshotRow {
  const outstanding = outstandingOfficers(row);
  return {
    clubNumber: row.clubNumber,
    clubName: row.clubName,
    district: row.district,
    division: row.division,
    area: row.area,
    clubStatus: row.clubStatus,
    trainedCount: row.trainedCount,
    meetsGoal: row.meetsGoal,
    inPersonRoles: trainedRoleCounts(row).inPerson,
    officialTrained: row.officialTrained,
    roles: row.roles.map((role) => ({
      role: role.role,
      status: role.status,
      label: roleStatusLabel(role),
      trained: role.trained.map((person) => person.name),
      outstanding: outstanding
        .filter((person) => person.role === role.role)
        .map((person) => person.name),
    })),
  };
}

/**
 * A snapshot of the Clubs report rows for a round. The "No club given" bucket is left out: the
 * result is per club.
 */
export function buildRoundSnapshot(input: {
  round: RoundDates;
  rows: ClubStatusRow[];
  official: Pick<OfficialListState, "state">;
  takenAt: Date;
  timeZone: string;
}): RoundSnapshotData {
  const clubs = input.rows.filter(
    (row): row is ClubStatusRow & { clubNumber: string } => row.clubNumber !== null,
  );
  const rolesTrained = { online: 0, inPerson: 0, total: 0 };
  for (const club of clubs) {
    const counts = trainedRoleCounts(club);
    rolesTrained.online += counts.online;
    rolesTrained.inPerson += counts.inPerson;
    rolesTrained.total += counts.total;
  }
  return {
    version: ROUND_SNAPSHOT_VERSION,
    round: {
      id: input.round.id,
      name: input.round.name,
      startsOn: dateKey(input.round.startsOn),
      endsOn: dateKey(input.round.endsOn),
    },
    takenAt: input.takenAt.toISOString(),
    timeZone: input.timeZone,
    clubScope: input.official.state === "ok" ? "all" : "tli",
    goal: OFFICERS_TRAINED_GOAL,
    summary: {
      clubs: clubs.length,
      clubsMeetingGoal: clubs.filter((row) => row.meetsGoal).length,
      clubsAtRisk: clubs.filter((row) => !row.meetsGoal).length,
      clubsWithNoneTrained: clubs.filter((row) => row.trainedCount === 0).length,
      rolesTrained,
    },
    rows: clubs.map(snapshotRow),
  };
}

// --- The one-page summary ----------------------------------------------------------------------

export const NO_DIVISION_LABEL = "No division";

/** How many clubs the summary lists as the top clubs. */
export const SUMMARY_TOP_CLUBS = 10;

export type DivisionLine = { division: string; clubs: number; meetingGoal: number };

export type RoundSummary = {
  divisions: DivisionLine[];
  /** The clubs with most roles trained (at least one), most first. */
  topClubs: SnapshotRow[];
  /** Clubs with no role trained, by division, area and name. */
  clubsAtZero: SnapshotRow[];
};

function clubName(row: SnapshotRow): string {
  return (row.clubName ?? row.clubNumber).toLowerCase();
}

function compareText(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b, undefined, { numeric: true });
}

/** The tables of the one-page summary: clubs at the goal per division, top clubs, clubs at 0. */
export function buildRoundSummary(
  data: Pick<RoundSnapshotData, "rows">,
  topLimit = SUMMARY_TOP_CLUBS,
): RoundSummary {
  const byDivision = new Map<string | null, DivisionLine>();
  for (const row of data.rows) {
    const key = row.division?.trim() || null;
    const line = byDivision.get(key) ?? {
      division: key ?? NO_DIVISION_LABEL,
      clubs: 0,
      meetingGoal: 0,
    };
    line.clubs += 1;
    if (row.meetsGoal) line.meetingGoal += 1;
    byDivision.set(key, line);
  }
  const divisions = [...byDivision.entries()]
    .sort(([a], [b]) => compareText(a, b))
    .map(([, line]) => line);

  const topClubs = data.rows
    .filter((row) => row.trainedCount > 0)
    .sort((a, b) => b.trainedCount - a.trainedCount || clubName(a).localeCompare(clubName(b)))
    .slice(0, topLimit);

  const clubsAtZero = data.rows
    .filter((row) => row.trainedCount === 0)
    .sort(
      (a, b) =>
        compareText(a.division, b.division) ||
        compareText(a.area, b.area) ||
        clubName(a).localeCompare(clubName(b)),
    );

  return { divisions, topClubs, clubsAtZero };
}

// --- CSV -------------------------------------------------------------------------------------

/** The snapshot's rows as CSV: one row per club, a status and names column per officer role. */
export function roundSnapshotCsv(data: RoundSnapshotData): string {
  const headers = [
    "Round",
    "Saved at",
    "Club number",
    "Club name",
    "District",
    "Division",
    "Area",
    "Roles trained",
    "Meets goal",
    "Roles trained in person",
    "Toastmasters count",
    "Club status",
    ...CLUB_OFFICER_ROLES.flatMap((role) => [
      `${role} status`,
      `${role} trained`,
      `${role} outstanding`,
    ]),
  ];
  const rows = data.rows.map((row) => {
    const roles = CLUB_OFFICER_ROLES.flatMap((role) => {
      const item = row.roles.find((entry) => entry.role === role);
      return [
        item?.label ?? "",
        item?.trained.join("; ") ?? "",
        item?.outstanding.join("; ") ?? "",
      ];
    });
    return [
      data.round.name,
      data.takenAt,
      row.clubNumber,
      row.clubName,
      row.district,
      row.division,
      row.area,
      `${row.trainedCount}/${CLUB_OFFICER_ROLES.length}`,
      row.meetsGoal ? "Yes" : "No",
      row.inPersonRoles,
      row.officialTrained,
      row.clubStatus,
      ...roles,
    ];
  });
  return csvDocument(headers, rows);
}

/** "Officer training round result: 74 clubs, 31 at 4 or more." */
export function roundSnapshotSummary(data: RoundSnapshotData): string {
  const { summary } = data;
  return `Saved the result of round "${data.round.name}": ${summary.clubsMeetingGoal} of ${summary.clubs} clubs with ${data.goal} or more officers trained, ${summary.clubsWithNoneTrained} with none (${summary.rolesTrained.online} roles trained online, ${summary.rolesTrained.inPerson} in person).`;
}

// --- Database --------------------------------------------------------------------------------

async function db() {
  return (await import("@/lib/prisma")).prisma;
}

/** The latest snapshot of a round that parses, with who took it, or null. */
export async function loadLatestSnapshot(roundId: string) {
  const prisma = await db();
  const snapshots = await prisma.roundSnapshot.findMany({
    where: { roundId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 5,
  });
  for (const snapshot of snapshots) {
    const data = parseRoundSnapshot(snapshot.data);
    if (data) {
      return {
        id: snapshot.id,
        createdAt: snapshot.createdAt,
        takenByName: snapshot.takenByName,
        data,
      };
    }
  }
  return null;
}

/** The latest snapshot per round (when and by whom), for the rounds list. */
export async function loadLatestSnapshotInfo(roundIds: string[]) {
  const prisma = await db();
  if (roundIds.length === 0) return new Map<string, { createdAt: Date; takenByName: string }>();
  const rows = await prisma.roundSnapshot.findMany({
    where: { roundId: { in: roundIds } },
    orderBy: [{ roundId: "asc" }, { createdAt: "desc" }],
    distinct: ["roundId"],
    select: { roundId: true, createdAt: true, takenByName: true },
  });
  return new Map(rows.map((row) => [row.roundId, row]));
}

export type RoundResult =
  | {
      source: "snapshot";
      snapshotId: string;
      savedAt: Date;
      takenByName: string;
      data: RoundSnapshotData;
    }
  | { source: "live"; data: RoundSnapshotData };

/** The round's latest saved result, else its result now (built from live data, not saved). */
export async function loadRoundResult(round: RoundDates, now = new Date()): Promise<RoundResult> {
  const latest = await loadLatestSnapshot(round.id);
  if (latest) {
    return {
      source: "snapshot",
      snapshotId: latest.id,
      savedAt: latest.createdAt,
      takenByName: latest.takenByName,
      data: latest.data,
    };
  }
  const { rows, official } = await loadClubStatus({ round });
  return {
    source: "live",
    data: buildRoundSnapshot({ round, rows, official, takenAt: now, timeZone: getTimeZone() }),
  };
}

/**
 * Saves the round's result now, with its audit entry. The Clubs report rows are read first
 * (they may call the reports API), then the snapshot and the entry are written together.
 */
export async function saveRoundSnapshot(roundId: string, actorId: string) {
  const prisma = await db();
  const round = await prisma.trainingRound.findUnique({ where: { id: roundId } });
  if (!round) return { ok: false as const, status: 404, error: "That round no longer exists." };

  const { rows, official } = await loadClubStatus({ round });
  const data = buildRoundSnapshot({
    round,
    rows,
    official,
    takenAt: new Date(),
    timeZone: getTimeZone(),
  });

  return prisma.$transaction(async (tx) => {
    const actor = await findActor(tx, actorId);
    if (!actor) return { ok: false as const, status: 403, error: "Forbidden" };
    const snapshot = await tx.roundSnapshot.create({
      data: { roundId: round.id, data, takenById: actor.id, takenByName: personLabel(actor) },
      select: { id: true, createdAt: true, takenByName: true },
    });
    await recordAudit(tx, {
      actor,
      action: AUDIT_ACTIONS.roundSnapshot,
      summary: roundSnapshotSummary(data),
    });
    return { ok: true as const, snapshot, summary: data.summary };
  });
}
