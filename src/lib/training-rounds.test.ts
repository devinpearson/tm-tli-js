import { describe, expect, test } from "bun:test";

import {
  buildClubReport,
  CLUB_OFFICER_ROLES,
  canRetake,
  clubOfficerRole,
  clubOfficerRoles,
  csvCell,
  currentRound,
  daysLeftInRound,
  defaultReportRound,
  filterClubs,
  filterOptions,
  getTimeZone,
  localDateKey,
  parseDateKey,
  type ReportCompletion,
  type RoundDates,
  roundEndsLabel,
  roundForCompletion,
  roundStatus,
  TRAINING_METHOD_LABELS,
  trainingMethod,
  validateRound,
} from "./training-rounds";

function round(id: string, startsOn: string, endsOn: string): RoundDates {
  return {
    id,
    name: `Round ${id}`,
    startsOn: new Date(`${startsOn}T00:00:00Z`),
    endsOn: new Date(`${endsOn}T00:00:00Z`),
  };
}

const rounds = [round("h1", "2026-07-01", "2026-08-31"), round("h2", "2027-01-01", "2027-02-28")];

function completion(overrides: Partial<ReportCompletion> = {}): ReportCompletion {
  return {
    userId: "u1",
    name: "Ann",
    memberNumber: "100",
    clubNumber: "1234",
    clubName: "Speakers Corner",
    district: "74",
    division: "A",
    area: "A1",
    officerRole: "Club President",
    courseTitle: "Club Officer Essentials",
    completedAt: new Date("2026-07-10T10:00:00Z"),
    ...overrides,
  };
}

describe("time zone", () => {
  test("defaults to UTC and ignores unknown zones", () => {
    expect(getTimeZone(undefined)).toBe("UTC");
    expect(getTimeZone("  ")).toBe("UTC");
    expect(getTimeZone("Africa/Johannesburg")).toBe("Africa/Johannesburg");
    const warn = console.warn;
    console.warn = () => {};
    expect(getTimeZone("Mars/Olympus")).toBe("UTC");
    console.warn = warn;
  });

  test("an instant's date depends on the zone", () => {
    const instant = new Date("2026-08-31T23:30:00Z");
    expect(localDateKey(instant, "UTC")).toBe("2026-08-31");
    expect(localDateKey(instant, "Africa/Johannesburg")).toBe("2026-09-01");
    expect(localDateKey(instant, "America/New_York")).toBe("2026-08-31");
  });

  test("parseDateKey accepts only real dates", () => {
    expect(parseDateKey("2026-07-01")?.toISOString()).toBe("2026-07-01T00:00:00.000Z");
    expect(parseDateKey("2026-02-30")).toBeNull();
    expect(parseDateKey("1/7/2026")).toBeNull();
    expect(parseDateKey("")).toBeNull();
  });
});

describe("roundForCompletion", () => {
  test("includes the first and last day", () => {
    expect(roundForCompletion(rounds, new Date("2026-07-01T00:00:00Z"))?.id).toBe("h1");
    expect(roundForCompletion(rounds, new Date("2026-08-31T23:59:59Z"))?.id).toBe("h1");
    expect(roundForCompletion(rounds, new Date("2026-09-01T00:00:00Z"))).toBeNull();
    expect(roundForCompletion(rounds, new Date("2027-01-15T12:00:00Z"))?.id).toBe("h2");
  });

  test("uses the configured time zone at the edges", () => {
    // 22:30 UTC on 31 August is already 1 September in Johannesburg.
    const late = new Date("2026-08-31T22:30:00Z");
    expect(roundForCompletion(rounds, late, "UTC")?.id).toBe("h1");
    expect(roundForCompletion(rounds, late, "Africa/Johannesburg")).toBeNull();
    // 23:00 UTC on 30 June is 1 July in Johannesburg.
    const early = new Date("2026-06-30T23:00:00Z");
    expect(roundForCompletion(rounds, early, "UTC")).toBeNull();
    expect(roundForCompletion(rounds, early, "Africa/Johannesburg")?.id).toBe("h1");
  });
});

describe("currentRound, roundStatus and defaultReportRound", () => {
  test("finds the round that today is in", () => {
    expect(currentRound(rounds, new Date("2026-07-15T08:00:00Z"))?.id).toBe("h1");
    expect(currentRound(rounds, new Date("2026-11-26T08:00:00Z"))).toBeNull();
    expect(currentRound([], new Date())).toBeNull();
  });

  test("labels rounds", () => {
    const now = new Date("2026-11-26T08:00:00Z");
    expect(roundStatus(rounds[0], now)).toBe("past");
    expect(roundStatus(rounds[1], now)).toBe("upcoming");
    expect(roundStatus(rounds[0], new Date("2026-08-31T12:00:00Z"))).toBe("current");
  });

  test("defaults to current, else the latest started, else the next", () => {
    expect(defaultReportRound(rounds, new Date("2027-01-02T00:00:00Z"))?.id).toBe("h2");
    expect(defaultReportRound(rounds, new Date("2026-11-26T00:00:00Z"))?.id).toBe("h1");
    expect(defaultReportRound(rounds, new Date("2027-06-01T00:00:00Z"))?.id).toBe("h2");
    expect(defaultReportRound(rounds, new Date("2026-01-01T00:00:00Z"))?.id).toBe("h1");
    expect(defaultReportRound([], new Date())).toBeNull();
  });
});

describe("validateRound", () => {
  test("accepts a valid round and trims the name", () => {
    const result = validateRound(
      { name: "  Round 3 ", startsOn: "2027-07-01", endsOn: "2027-08-31" },
      rounds,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe("Round 3");
      expect(result.value.startsOn.toISOString()).toBe("2027-07-01T00:00:00.000Z");
    }
  });

  test("allows a one-day round", () => {
    expect(
      validateRound({ name: "Day", startsOn: "2027-05-05", endsOn: "2027-05-05" }, []).ok,
    ).toBe(true);
  });

  test("requires a name and real dates in order", () => {
    expect(validateRound({ name: " ", startsOn: "2027-07-01", endsOn: "2027-08-31" }, [])).toEqual({
      ok: false,
      error: expect.stringContaining("name"),
    });
    expect(validateRound({ name: "R", startsOn: "", endsOn: "2027-08-31" }, []).ok).toBe(false);
    expect(validateRound({ name: "R", startsOn: "2027-07-01", endsOn: "nope" }, []).ok).toBe(false);
    expect(validateRound({ name: "R", startsOn: "2027-08-31", endsOn: "2027-07-01" }, [])).toEqual({
      ok: false,
      error: expect.stringContaining("before the first day"),
    });
  });

  test("refuses overlaps, including sharing one day", () => {
    const result = validateRound(
      { name: "R", startsOn: "2026-08-31", endsOn: "2026-09-30" },
      rounds,
    );
    expect(result).toEqual({ ok: false, error: expect.stringContaining("Round h1") });
    expect(
      validateRound({ name: "R", startsOn: "2026-06-01", endsOn: "2027-12-31" }, rounds).ok,
    ).toBe(false);
    expect(
      validateRound({ name: "R", startsOn: "2026-09-01", endsOn: "2026-12-31" }, rounds).ok,
    ).toBe(true);
  });

  test("doesn't compare a round with itself when editing", () => {
    expect(
      validateRound({ name: "R", startsOn: "2026-06-15", endsOn: "2026-08-31" }, rounds, "h1").ok,
    ).toBe(true);
  });
});

describe("clubOfficerRole", () => {
  test("recognises only the seven club roles", () => {
    expect(CLUB_OFFICER_ROLES).toHaveLength(7);
    expect(clubOfficerRole("Club President")).toBe("Club President");
    expect(clubOfficerRole(" sergeant at arms ")).toBe("Sergeant at Arms");
    expect(clubOfficerRole("Area Director")).toBeNull();
    expect(clubOfficerRole("Other")).toBeNull();
    expect(clubOfficerRole("")).toBeNull();
    expect(clubOfficerRole(null)).toBeNull();
  });
});

describe("buildClubReport", () => {
  const roles = [
    "Club President",
    "Vice President Education",
    "Vice President Membership",
    "Club Treasurer",
  ];

  test("meets the goal with four distinct roles", () => {
    const report = buildClubReport(
      roles.map((officerRole, index) =>
        completion({ userId: `u${index}`, name: `P${index}`, officerRole }),
      ),
    );
    expect(report).toHaveLength(1);
    expect(report[0].rolesCovered).toBe(4);
    expect(report[0].meetsGoal).toBe(true);
    expect(report[0].roles.map((role) => role.role)).toEqual([...CLUB_OFFICER_ROLES]);
    expect(report[0].roles[0].people.map((person) => person.name)).toEqual(["P0"]);
  });

  test("counts a person once however many courses they finished", () => {
    const report = buildClubReport([
      completion({ courseTitle: "Essentials" }),
      completion({ courseTitle: "President track", completedAt: new Date("2026-07-20Z") }),
      completion({ courseTitle: "Essentials", completedAt: new Date("2026-07-21Z") }),
    ]);
    const president = report[0].roles[0].people;
    expect(president).toHaveLength(1);
    expect(president[0].courses).toEqual(["Essentials", "President track"]);
    expect(report[0].rolesCovered).toBe(1);
  });

  test("keeps in-person credits apart from course titles", () => {
    const report = buildClubReport([
      completion({ courseTitle: "Trained in person", credit: { reason: "TLI Durban" } }),
      completion({ courseTitle: "Essentials", completedAt: new Date("2026-07-20Z") }),
    ]);
    const [person] = report[0].roles[0].people;
    expect(person.courses).toEqual(["Essentials"]);
    expect(person.inPerson).toEqual(["TLI Durban"]);
    expect(trainingMethod(person)).toBe("both");
    expect(trainingMethod({ courses: [], inPerson: ["x"] })).toBe("in_person");
    expect(trainingMethod({ courses: ["Essentials"] })).toBe("online");
    expect(TRAINING_METHOD_LABELS.in_person).toBe("In person");
  });

  test("uses a person's most recent role, so one person can't cover two roles", () => {
    const report = buildClubReport([
      completion({ officerRole: "Club Secretary", completedAt: new Date("2026-07-20Z") }),
      completion({ officerRole: "Club President", completedAt: new Date("2026-07-05Z") }),
    ]);
    expect(report[0].rolesCovered).toBe(1);
    expect(report[0].roles[4].people.map((person) => person.name)).toEqual(["Ann"]);
  });

  test("two people in the same role cover it once", () => {
    const report = buildClubReport([
      completion({ userId: "a", name: "Ann" }),
      completion({ userId: "b", name: "Bob" }),
      completion({ userId: "c", name: "Cy", officerRole: "Club Treasurer" }),
      completion({ userId: "d", name: "Di", officerRole: "Sergeant at Arms" }),
    ]);
    expect(report[0].rolesCovered).toBe(3);
    expect(report[0].meetsGoal).toBe(false);
    expect(report[0].roles[0].people.map((person) => person.name)).toEqual(["Ann", "Bob"]);
  });

  test("lists district roles, Other and no role separately", () => {
    const report = buildClubReport([
      completion({ userId: "a", officerRole: "Area Director" }),
      completion({ userId: "b", officerRole: "Other" }),
      completion({ userId: "c", officerRole: null }),
      completion({ userId: "d", officerRole: "Club President" }),
    ]);
    expect(report[0].rolesCovered).toBe(1);
    expect(report[0].otherCompletions).toHaveLength(3);
  });

  test("takes club details from the most recent completion", () => {
    const report = buildClubReport([
      completion({ clubName: "New name", area: "A2", completedAt: new Date("2026-08-01Z") }),
      completion({ userId: "u2", clubName: "Old name", completedAt: new Date("2026-07-01Z") }),
    ]);
    expect(report[0].clubName).toBe("New name");
    expect(report[0].area).toBe("A2");
  });

  test("groups by club number and puts completions without a club last", () => {
    const report = buildClubReport([
      completion({ userId: "a", clubNumber: null, clubName: null }),
      completion({ userId: "b", clubNumber: " ", clubName: "Typed" }),
      completion({ userId: "c", clubNumber: "99", clubName: "Zed", district: "74" }),
      completion({ userId: "d", clubNumber: "1234", clubName: "Alpha", district: "74" }),
      completion({ userId: "e", clubNumber: "1234", clubName: "Alpha", district: "74" }),
    ]);
    expect(report.map((row) => row.clubNumber)).toEqual(["1234", "99", null]);
    expect(report[2].clubName).toBeNull();
    expect(report[2].meetsGoal).toBe(false);
    expect(report[2].roles[0].people).toHaveLength(2);
  });

  test("an empty round has no clubs", () => {
    expect(buildClubReport([])).toEqual([]);
  });
});

describe("filters and summary", () => {
  const report = buildClubReport([
    ...["Club President", "Club Secretary", "Club Treasurer", "Sergeant at Arms"].map(
      (officerRole, index) => completion({ userId: `x${index}`, officerRole }),
    ),
    completion({ userId: "y", clubNumber: "55", clubName: "B", division: "B", area: "B3" }),
    completion({ userId: "z", clubNumber: null }),
  ]);

  test("filters by district, division and area, ignoring case", () => {
    expect(filterClubs(report, { division: "b" }).map((row) => row.clubNumber)).toEqual(["55"]);
    expect(
      filterClubs(report, { district: "74", area: "A1" }).map((row) => row.clubNumber),
    ).toEqual(["1234", null]);
    expect(filterClubs(report, {})).toHaveLength(3);
  });

  test("lists filter options", () => {
    expect(filterOptions(report)).toEqual({
      districts: ["74"],
      divisions: ["A", "B"],
      areas: ["A1", "B3"],
    });
  });
});

describe("CSV", () => {
  test("csvCell quotes and neutralises formulas", () => {
    expect(csvCell("plain")).toBe('"plain"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("=HYPERLINK(1)")).toBe('"\'=HYPERLINK(1)"');
    expect(csvCell("+27")).toBe('"\'+27"');
    expect(csvCell("-1")).toBe('"\'-1"');
    expect(csvCell("@SUM")).toBe('"\'@SUM"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(4)).toBe('"4"');
  });
});

describe("canRetake", () => {
  const current = rounds[0];
  const base = {
    officerTraining: true,
    completed: true,
    completionDates: [new Date("2026-03-01T10:00:00Z")],
    round: current,
  };

  test("allowed when the only completions are from before this round", () => {
    expect(canRetake(base)).toBe(true);
    expect(canRetake({ ...base, completionDates: [] })).toBe(true);
  });

  test("refused when already completed in this round", () => {
    expect(
      canRetake({
        ...base,
        completionDates: [...base.completionDates, new Date("2026-07-05T10:00:00Z")],
      }),
    ).toBe(false);
  });

  test("refused for other courses, unfinished courses, or between rounds", () => {
    expect(canRetake({ ...base, officerTraining: false })).toBe(false);
    expect(canRetake({ ...base, completed: false })).toBe(false);
    expect(canRetake({ ...base, round: null })).toBe(false);
  });

  test("uses the time zone for a completion at the round's edge", () => {
    const late = { ...base, completionDates: [new Date("2026-06-30T23:00:00Z")] };
    expect(canRetake({ ...late, timeZone: "UTC" })).toBe(true);
    expect(canRetake({ ...late, timeZone: "Africa/Johannesburg" })).toBe(false);
  });
});

describe("round end wording", () => {
  const round = {
    id: "r",
    name: "Nov–Feb",
    startsOn: new Date("2026-11-01T00:00:00Z"),
    endsOn: new Date("2027-02-28T00:00:00Z"),
  };

  test("counts today as an open day", () => {
    expect(daysLeftInRound(round, new Date("2027-02-28T10:00:00Z"))).toBe(1);
    expect(daysLeftInRound(round, new Date("2027-02-27T10:00:00Z"))).toBe(2);
    expect(daysLeftInRound(round, new Date("2026-11-26T10:00:00Z"))).toBe(95);
    expect(daysLeftInRound(round, new Date("2027-03-02T10:00:00Z"))).toBe(0);
  });

  test("uses the district's time zone for 'today'", () => {
    // 23:30 UTC on 27 Feb is already 28 Feb in Johannesburg (UTC+2).
    const lateEvening = new Date("2027-02-27T23:30:00Z");
    expect(daysLeftInRound(round, lateEvening, "UTC")).toBe(2);
    expect(daysLeftInRound(round, lateEvening, "Africa/Johannesburg")).toBe(1);
  });

  test("reads naturally", () => {
    expect(roundEndsLabel(round, new Date("2027-02-26T10:00:00Z"))).toBe(
      "ends 28 February 2027 · 3 days left",
    );
    expect(roundEndsLabel(round, new Date("2027-02-28T10:00:00Z"))).toBe(
      "ends 28 February 2027 · last day today",
    );
  });
});

describe("several officer roles", () => {
  test("clubOfficerRoles: club roles among main and additional, each once", () => {
    expect(
      clubOfficerRoles({
        officerRole: "Area Director",
        additionalOfficerRoles: ["club treasurer", "Club Treasurer", "Club President"],
      }),
    ).toEqual(["Club Treasurer", "Club President"]);
    expect(clubOfficerRoles({ officerRole: "Other" })).toEqual([]);
  });

  test("buildClubReport counts a person for every role of their latest completion", () => {
    const [row] = buildClubReport([
      completion({ officerRole: "Club Secretary", completedAt: new Date("2026-07-01Z") }),
      completion({
        officerRole: "Club Secretary",
        additionalOfficerRoles: ["Club Treasurer", "Sergeant at Arms"],
        completedAt: new Date("2026-07-05Z"),
      }),
    ]);
    expect(row.rolesCovered).toBe(3);
    expect(row.roles.find((item) => item.role === "Club Treasurer")?.people[0].name).toBe("Ann");
  });
});
