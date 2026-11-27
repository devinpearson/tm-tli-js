import { describe, expect, test } from "bun:test";

import {
  buildClubTimeline,
  CLUB_NOTE_MAX_LENGTH,
  canDeleteClubNote,
  cleanNoteBody,
  clubNoteAuditSummary,
  clubNoteInputSchema,
  noteExcerpt,
  reminderEntryText,
} from "./club-notes";

const note = (id: string, at: string, overrides: Record<string, unknown> = {}) => ({
  id,
  clubNumber: "1001",
  roundId: "r2",
  body: `Note ${id}`,
  authorId: "leader",
  authorName: "Rajesh Naidoo",
  createdAt: new Date(at),
  ...overrides,
});

const reminder = (id: string, at: string, recipients = 2) => ({
  id,
  clubNumber: "1001",
  roundId: "r1",
  sentByName: "Ann Peters",
  recipients,
  createdAt: new Date(at),
});

describe("buildClubTimeline", () => {
  const roundNames = new Map([
    ["r1", "Round 1"],
    ["r2", "Round 2"],
  ]);

  test("merges notes and reminders, newest first, with round names", () => {
    const entries = buildClubTimeline({
      notes: [note("n1", "2026-11-20T10:00:00Z"), note("n2", "2026-11-26T10:00:00Z")],
      reminders: [reminder("c1", "2026-11-24T10:00:00Z", 1)],
      roundNames,
      viewer: { id: "leader", isAdmin: false },
    });
    expect(entries.map((entry) => [entry.kind, entry.id])).toEqual([
      ["note", "n2"],
      ["reminder", "c1"],
      ["note", "n1"],
    ]);
    expect(entries[1]).toMatchObject({
      text: "Reminder email sent to 1 officer",
      author: "Ann P.",
      roundName: "Round 1",
      dateLabel: "24 Nov 2026",
      canDelete: false,
    });
    expect(entries[0]).toMatchObject({
      text: "Note n2",
      author: "Rajesh N.",
      roundName: "Round 2",
      at: "2026-11-26T10:00:00.000Z",
    });
  });

  test("only the author's and, for admins, every note can be deleted", () => {
    const notes = [
      note("mine", "2026-11-20T10:00:00Z"),
      note("theirs", "2026-11-21T10:00:00Z", { authorId: "other" }),
    ];
    const asLeader = buildClubTimeline({
      notes,
      reminders: [],
      roundNames,
      viewer: { id: "leader", isAdmin: false },
    });
    expect(asLeader.map((entry) => [entry.id, entry.canDelete])).toEqual([
      ["theirs", false],
      ["mine", true],
    ]);
    const asAdmin = buildClubTimeline({
      notes,
      reminders: [],
      roundNames,
      viewer: { id: "admin", isAdmin: true },
    });
    expect(asAdmin.every((entry) => entry.canDelete)).toBe(true);
  });

  test("a note from a deleted round or a deleted account still shows", () => {
    const [entry] = buildClubTimeline({
      notes: [note("n", "2026-11-20T10:00:00Z", { roundId: "gone", authorId: null })],
      reminders: [],
      roundNames,
      viewer: { id: "leader", isAdmin: false },
    });
    expect(entry).toMatchObject({ roundName: null, canDelete: false, author: "Rajesh N." });
  });
});

describe("canDeleteClubNote", () => {
  test("authors and admins", () => {
    expect(canDeleteClubNote({ authorId: "a" }, { id: "a", isAdmin: false })).toBe(true);
    expect(canDeleteClubNote({ authorId: "a" }, { id: "b", isAdmin: false })).toBe(false);
    expect(canDeleteClubNote({ authorId: null }, { id: "b", isAdmin: false })).toBe(false);
    expect(canDeleteClubNote({ authorId: null }, { id: "b", isAdmin: true })).toBe(true);
  });
});

describe("clubNoteInputSchema", () => {
  test("trims and keeps a short note", () => {
    const parsed = clubNoteInputSchema.parse({ clubNumber: "1001", body: "  AD called Tuesday  " });
    expect(parsed.body).toBe("AD called Tuesday");
  });

  test("refuses an empty or long note", () => {
    expect(clubNoteInputSchema.safeParse({ clubNumber: "1001", body: "   " }).success).toBe(false);
    expect(
      clubNoteInputSchema.safeParse({ clubNumber: "1001", body: "\u0000\u0007" }).success,
    ).toBe(false);
    const long = "x".repeat(CLUB_NOTE_MAX_LENGTH + 1);
    const result = clubNoteInputSchema.safeParse({ clubNumber: "1001", body: long });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe("Keep notes to 280 characters.");
    expect(
      clubNoteInputSchema.safeParse({ clubNumber: "1001", body: "x".repeat(CLUB_NOTE_MAX_LENGTH) })
        .success,
    ).toBe(true);
  });
});

describe("cleanNoteBody", () => {
  test("drops control characters and folds blank lines, keeping line breaks", () => {
    expect(cleanNoteBody("Called\u0007 the VPE\r\n\r\n\r\n\r\nback on 10th")).toBe(
      "Called the VPE\n\nback on 10th",
    );
  });
});

describe("noteExcerpt and the audit summary", () => {
  test("first line, cut with an ellipsis", () => {
    expect(noteExcerpt("First line\nsecond")).toBe("First line");
    expect(noteExcerpt("abcdefghij", 5)).toBe("abcd…");
  });

  test("names the club and keeps only the start of a long note", () => {
    const body = `President away until the 10th. ${"More detail. ".repeat(10)}`;
    const summary = clubNoteAuditSummary({
      added: true,
      club: { clubNumber: "1001", clubName: "Alpha Speakers" },
      body,
    });
    expect(summary).toStartWith(
      'Added a note on Alpha Speakers (#1001): "President away until the 10th.',
    );
    expect(summary).toEndWith('…"');
    expect(summary.length).toBeLessThan(120);
    expect(clubNoteAuditSummary({ added: false, club: { clubNumber: "1001" }, body: "Hi" })).toBe(
      'Deleted a note on club #1001: "Hi"',
    );
  });

  test("reminder entries count officers", () => {
    expect(reminderEntryText(2)).toBe("Reminder email sent to 2 officers");
  });
});
