import { describe, expect, test } from "bun:test";

import {
  ATTENDANCE_MAX_ROWS,
  type AttendanceUser,
  attendanceSummary,
  creditAsCompletion,
  creditSummary,
  detectDelimiter,
  headerColumns,
  IN_PERSON_COURSE_LABEL,
  matchAttendance,
  memberNumberKey,
  type ParsedAttendance,
  parseAttendance,
  parseCsv,
  validateCreditInput,
  validateReason,
  validateTrainedOn,
} from "./training-credits";

const round = {
  name: "Round 1",
  startsOn: new Date("2026-06-01T00:00:00Z"),
  endsOn: new Date("2026-08-31T00:00:00Z"),
};

function parsed(text: string): ParsedAttendance {
  const result = parseAttendance(text);
  if ("ok" in result) throw new Error(result.error);
  return result;
}

describe("parseCsv", () => {
  test("reads quoted cells, doubled quotes, CRLF and a byte order mark", () => {
    const rows = parseCsv('﻿name,note\r\n"Smith, Ann","said ""hi"""\r\n');
    expect(rows).toEqual([
      { line: 1, cells: ["name", "note"] },
      { line: 2, cells: ["Smith, Ann", 'said "hi"'] },
    ]);
  });

  test("keeps line breaks inside quotes and counts lines past them", () => {
    const rows = parseCsv('a,"two\nlines"\nb,c');
    expect(rows[0].cells).toEqual(["a", "two\nlines"]);
    expect(rows[1]).toEqual({ line: 3, cells: ["b", "c"] });
  });

  test("detects semicolons and tabs, trims cells and drops blank lines", () => {
    expect(parseCsv("a; b\n\n ;\nc;d")).toEqual([
      { line: 1, cells: ["a", "b"] },
      { line: 4, cells: ["c", "d"] },
    ]);
    expect(parseCsv("a\tb")[0].cells).toEqual(["a", "b"]);
    expect(detectDelimiter('"x;y",z')).toBe(",");
    expect(detectDelimiter("one value")).toBe(",");
  });
});

describe("memberNumberKey", () => {
  test("matches Toastmasters numbers however they're written", () => {
    expect(memberNumberKey("PN-01234567")).toBe("#1234567");
    expect(memberNumberKey("pn 1234567")).toBe("#1234567");
    expect(memberNumberKey("01234567")).toBe("#1234567");
    expect(memberNumberKey("PN1234567")).toBe("#1234567");
  });

  test("compares other numbers in upper case without spaces", () => {
    expect(memberNumberKey("ab 12")).toBe("AB12");
    expect(memberNumberKey("  ")).toBeNull();
    expect(memberNumberKey(null)).toBeNull();
  });
});

describe("headerColumns", () => {
  test("finds member number, email and name columns, not club ones", () => {
    expect(headerColumns(["Club number", "Club name", "Member ID", "Full name", "E-mail"])).toEqual(
      { member: 2, email: 4, name: 3 },
    );
  });

  test("a row with data in it isn't a header", () => {
    expect(headerColumns(["Ann", "PN-1234567"])).toBeNull();
    expect(headerColumns(["ann@example.test"])).toBeNull();
    expect(headerColumns(["Ann", "Smith"])).toBeNull();
  });
});

describe("parseAttendance", () => {
  test("uses a header row's columns", () => {
    const result = parsed(
      "Name;Member number;Email\nAnn;PN-01;ann@example.test\nBob;;bob@example.test",
    );
    expect(result.hasHeader).toBe(true);
    expect(result.entries).toEqual([
      { line: 2, memberNumber: "PN-01", email: "ann@example.test", name: "Ann" },
      { line: 3, memberNumber: null, email: "bob@example.test", name: "Bob" },
    ]);
  });

  test("without a header, picks out emails, member numbers and a name", () => {
    const result = parsed("Ann Smith,PN-01234567\nbob@example.test\n7654321,Cy");
    expect(result.hasHeader).toBe(false);
    expect(result.entries.map((entry) => [entry.name, entry.memberNumber, entry.email])).toEqual([
      ["Ann Smith", "PN-01234567", null],
      [null, null, "bob@example.test"],
      ["Cy", "7654321", null],
    ]);
  });

  test("lists rows without an identifier and skips repeats", () => {
    const result = parsed("PN-01234567\nJust a name\n01234567\nann@example.test\nANN@example.test");
    expect(result.entries).toHaveLength(2);
    expect(result.invalid).toEqual([{ line: 2, text: "Just a name" }]);
    expect(result.duplicates).toBe(2);
  });

  test("refuses headings without an identifier column, an empty list and too many rows", () => {
    expect(parseAttendance("Name,Club\nAnn,Speakers")).toMatchObject({ ok: false });
    expect(parseAttendance(" \n ")).toMatchObject({ ok: false, error: "The list is empty." });
    const many = Array.from({ length: ATTENDANCE_MAX_ROWS + 1 }, (_, i) => `${1000 + i}`).join(
      "\n",
    );
    expect(parseAttendance(many)).toMatchObject({ ok: false });
  });
});

function user(overrides: Partial<AttendanceUser> = {}): AttendanceUser {
  return {
    id: "u1",
    name: "Ann Smith",
    email: "ann@example.test",
    memberNumber: "PN-01234567",
    clubNumber: "1234",
    clubName: "Speakers Corner",
    district: "74",
    division: "A",
    area: "01",
    officerRole: "Club President",
    ...overrides,
  };
}

describe("matchAttendance", () => {
  const users = [
    user(),
    user({ id: "u2", name: "Bob", email: "bob@example.test", memberNumber: "PN-2222" }),
    user({ id: "u3", name: "Cy", email: "cy@example.test", memberNumber: "333", clubNumber: null }),
    user({
      id: "u4",
      name: "Di",
      email: "di@example.test",
      memberNumber: "444",
      officerRole: "Area Director",
    }),
    user({
      id: "u5",
      name: "Ed",
      email: "ed@example.test",
      memberNumber: "555",
      officerRole: "club secretary",
    }),
  ];

  test("sorts people into credit, already credited, not creditable and unmatched", () => {
    const preview = matchAttendance(
      parsed("1234567\nBOB@example.test\n333\n444\n999\nPN-0002222\n555"),
      users,
      new Set(["u2"]),
    );
    expect(preview.toCredit.map((item) => [item.user.id, item.role])).toEqual([
      ["u1", "Club President"],
      ["u5", "Club Secretary"],
    ]);
    expect(preview.alreadyCredited.map((item) => item.user.id)).toEqual(["u2"]);
    expect(preview.notCreditable.map((item) => [item.user.id, item.problem])).toEqual([
      ["u3", "No club on their profile"],
      ["u4", "Area Director isn't a club officer role"],
    ]);
    expect(preview.unmatched).toEqual([{ line: 5, memberNumber: "999", email: null, name: null }]);
    // PN-0002222 is Bob again, matched by email the first time.
    expect(preview.duplicates).toBe(1);
  });

  test("prefers the member number over the email", () => {
    const preview = matchAttendance(parsed("PN-2222,ann@example.test"), users, new Set());
    expect(preview.toCredit[0].user.id).toBe("u2");
  });
});

describe("validation", () => {
  test("a reason is required and kept short", () => {
    expect(validateReason("  Attended   TLI Durban ")).toEqual({
      ok: true,
      reason: "Attended TLI Durban",
    });
    expect(validateReason("x").ok).toBe(false);
    expect(validateReason("x".repeat(201)).ok).toBe(false);
  });

  test("a training date is optional and within the round", () => {
    expect(validateTrainedOn("", round)).toEqual({ ok: true, trainedOn: null });
    expect(validateTrainedOn("2026-07-12", round)).toEqual({
      ok: true,
      trainedOn: new Date("2026-07-12T00:00:00Z"),
    });
    expect(validateTrainedOn("2026-09-01", round).ok).toBe(false);
    expect(validateTrainedOn("12 July", round).ok).toBe(false);
  });

  test("a credit needs a club number and a club officer role", () => {
    const input = { clubNumber: "001234", officerRole: "club president", reason: "TLI Durban" };
    expect(validateCreditInput(input, round)).toEqual({
      ok: true,
      value: {
        clubNumber: "1234",
        officerRole: "Club President",
        reason: "TLI Durban",
        trainedOn: null,
      },
    });
    expect(validateCreditInput({ ...input, clubNumber: "abc" }, round).ok).toBe(false);
    expect(validateCreditInput({ ...input, officerRole: "Area Director" }, round).ok).toBe(false);
    expect(validateCreditInput({ ...input, reason: "" }, round).ok).toBe(false);
  });
});

describe("summaries", () => {
  test("say who, which round, role, club and why", () => {
    const text = creditSummary({
      user: { name: "Ann", email: "ann@example.test" },
      roundName: "Round 1",
      clubNumber: "1234",
      clubName: "Speakers Corner",
      officerRole: "Club President",
      reason: "TLI Durban",
      granted: true,
    });
    expect(text).toContain("Ann <ann@example.test>");
    expect(text).toContain('"Round 1"');
    expect(text).toContain("Club President of Speakers Corner (#1234)");
    expect(text).toContain("TLI Durban");
    expect(
      creditSummary({
        user: { name: null, email: "ann@example.test" },
        roundName: "Round 1",
        clubNumber: "1234",
        officerRole: "Club President",
        reason: "TLI Durban",
        granted: false,
      }),
    ).toStartWith("Removed ann@example.test's in-person training credit");
  });

  test("an import is summarised with counts only", () => {
    expect(
      attendanceSummary({
        roundName: "Round 1",
        reason: "TLI Durban",
        credited: 3,
        alreadyCredited: 1,
        notCreditable: 0,
        unmatched: 2,
      }),
    ).toBe(
      'Credited 3 officers with officer training in person for "Round 1" from an attendance list. Reason: TLI Durban. Not credited: 1 already credited, 2 not registered on TLI.',
    );
  });
});

describe("creditAsCompletion", () => {
  test("is a completion marked as a credit, dated the training day when known", () => {
    const createdAt = new Date("2026-07-20T09:00:00Z");
    const credit = {
      userId: "u1",
      name: "Ann",
      memberNumber: "PN-1",
      clubNumber: "1234",
      clubName: null,
      district: "74",
      division: null,
      area: null,
      officerRole: "Club President",
      reason: "TLI Durban",
      trainedOn: null,
      createdAt,
    };
    expect(creditAsCompletion(credit)).toMatchObject({
      courseTitle: IN_PERSON_COURSE_LABEL,
      completedAt: createdAt,
      credit: { reason: "TLI Durban" },
    });
    const trainedOn = new Date("2026-07-12T00:00:00Z");
    expect(creditAsCompletion({ ...credit, trainedOn }).completedAt).toEqual(trainedOn);
  });
});
