import { describe, expect, test } from "bun:test";
import {
  buildClubStatus,
  type ClubOfficer,
  clubStatusCsv,
  districtsToList,
  goalCount,
  goalStatusLabel,
  MAX_LISTED_DISTRICTS,
  markTrainedLastRound,
  NOT_TRAINED_IN_ROUND,
  officialDifference,
  officialPeriodFor,
  officialTrainedCount,
  onlyClubs,
  outstandingOfficers,
  outstandingPeople,
  outstandingUserIds,
  roleStatusLabel,
  roleTrainedDates,
  summarizeClubStatus,
  trainedInPersonOnly,
  trainedRoleCounts,
} from "./club-status";
import type { ListedClub } from "./clubs";
import { CLUB_OFFICER_ROLES, type ReportCompletion } from "./training-rounds";

const round = { endsOn: new Date("2026-08-31T00:00:00Z") };

function completion(overrides: Partial<ReportCompletion> = {}): ReportCompletion {
  return {
    userId: "u1",
    name: "Ann Smith",
    memberNumber: "100",
    clubNumber: "1234",
    clubName: "Speakers Corner",
    district: "74",
    division: "A",
    area: "01",
    officerRole: "Club President",
    courseTitle: "Club Officer Essentials",
    completedAt: new Date("2026-07-10T10:00:00Z"),
    ...overrides,
  };
}

function officer(overrides: Partial<ClubOfficer> = {}): ClubOfficer {
  return {
    userId: "o1",
    name: "Bob Jones",
    clubNumber: "1234",
    clubName: "Speakers Corner",
    district: "74",
    division: "A",
    area: "01",
    officerRole: "Club Secretary",
    startedOfficerTraining: false,
    ...overrides,
  };
}

function listed(overrides: Partial<ListedClub> = {}): ListedClub {
  return {
    clubNumber: "777",
    clubName: "Quiet Club",
    district: "74",
    division: "B",
    area: "02",
    status: "Active",
    officersTrained: { round1: 3, round2: 0 },
    fiscalYear: "2026-2027",
    ...overrides,
  };
}

function role(row: ReturnType<typeof buildClubStatus>[number], name: string) {
  const found = row.roles.find((item) => item.role === name);
  if (!found) throw new Error(`no role ${name}`);
  return found;
}

describe("officialPeriodFor", () => {
  test("rounds ending June to October are period 1 of the year starting that July", () => {
    expect(officialPeriodFor({ endsOn: new Date("2026-08-31Z") })).toEqual({
      fiscalYear: "2026-2027",
      period: 1,
    });
    expect(officialPeriodFor({ endsOn: new Date("2026-06-30Z") }).fiscalYear).toBe("2026-2027");
  });

  test("rounds ending November to May are period 2", () => {
    expect(officialPeriodFor({ endsOn: new Date("2027-02-28Z") })).toEqual({
      fiscalYear: "2026-2027",
      period: 2,
    });
    expect(officialPeriodFor({ endsOn: new Date("2026-12-31Z") })).toEqual({
      fiscalYear: "2026-2027",
      period: 2,
    });
  });

  test("the official count is for the matching period and year only", () => {
    const club = listed({ officersTrained: { round1: 5, round2: 2 } });
    expect(officialTrainedCount(club, round)).toBe(5);
    expect(officialTrainedCount(club, { endsOn: new Date("2027-02-28Z") })).toBe(2);
    expect(officialTrainedCount(club, { endsOn: new Date("2027-08-31Z") })).toBeNull();
  });
});

describe("buildClubStatus", () => {
  test("gives each role trained, in progress, registered or not registered", () => {
    const [row] = buildClubStatus({
      completions: [completion()],
      officers: [
        officer({ userId: "o1", officerRole: "Club Secretary" }),
        officer({
          userId: "o2",
          name: "Cy",
          officerRole: "Club Treasurer",
          startedOfficerTraining: true,
        }),
        // Trained this round, so never outstanding.
        officer({ userId: "u1", name: "Ann Smith", officerRole: "Club President" }),
      ],
      round,
    });
    expect(role(row, "Club President").status).toBe("trained");
    expect(role(row, "Club President").outstanding).toEqual([]);
    expect(role(row, "Club Treasurer").status).toBe("in_progress");
    expect(role(row, "Club Secretary").status).toBe("registered");
    expect(role(row, "Sergeant at Arms").status).toBe("not_registered");
    expect(row.trainedCount).toBe(1);
    expect(row.needed).toBe(3);
    expect(row.meetsGoal).toBe(false);
    expect(outstandingOfficers(row).map((person) => [person.name, person.status])).toEqual([
      ["Bob Jones", "registered"],
      ["Cy", "in_progress"],
    ]);
  });

  test("in progress wins over registered when two people hold a role", () => {
    const [row] = buildClubStatus({
      completions: [],
      officers: [
        officer({ userId: "a", name: "A" }),
        officer({ userId: "b", name: "B", startedOfficerTraining: true }),
      ],
      round,
    });
    const secretary = role(row, "Club Secretary");
    expect(secretary.status).toBe("in_progress");
    expect(secretary.outstanding.map((person) => person.name)).toEqual(["B", "A"]);
  });

  test("ignores profiles without a club or with a district role", () => {
    const rows = buildClubStatus({
      completions: [],
      officers: [
        officer({ clubNumber: null }),
        officer({ userId: "x", officerRole: "Area Director" }),
        officer({ userId: "y", officerRole: null }),
      ],
      round,
    });
    expect(rows).toEqual([]);
  });

  test("includes listed clubs with nobody on TLI, with Toastmasters' count", () => {
    const rows = buildClubStatus({
      completions: [],
      officers: [officer()],
      listedClubs: [listed(), listed({ clubNumber: "00001234", clubName: "Speakers Corner TM" })],
      round,
    });
    expect(rows.map((row) => row.clubNumber)).toEqual(["777", "1234"]);
    const quiet = rows[0];
    expect(quiet.listed).toBe(true);
    expect(quiet.trainedCount).toBe(0);
    expect(quiet.officialTrained).toBe(3);
    // Toastmasters' 3 is the higher count, so one more is needed.
    expect(quiet.needed).toBe(1);
    expect(quiet.goalSource).toBe("toastmasters");
    expect(quiet.roles.every((item) => item.status === "not_registered")).toBe(true);
    // The listing's details win over the profile's.
    expect(rows[1].clubName).toBe("Speakers Corner TM");
  });

  test("carries Toastmasters' report date and explains a difference", () => {
    const [row] = buildClubStatus({
      completions: [
        completion(),
        completion({
          userId: "u2",
          name: "Cy",
          officerRole: "Club Treasurer",
          completedAt: new Date("2026-07-20T10:00:00Z"),
        }),
      ],
      officers: [],
      listedClubs: [
        listed({
          clubNumber: "1234",
          asOf: "2026-07-15",
          officersTrained: { round1: 1, round2: 0 },
        }),
      ],
      round,
    });
    expect(row.officialAsOf).toBe("2026-07-15");
    expect(roleTrainedDates(row)).toEqual([
      new Date("2026-07-10T10:00:00Z"),
      new Date("2026-07-20T10:00:00Z"),
    ]);
    expect(officialDifference(row, { audience: "leader", now: new Date("2026-07-21Z") })).toEqual({
      kind: "trained_after_update",
      text: "Trained on TLI after Toastmasters' last update (15 Jul)",
    });
    // A listing without a date (or no listing) gives null.
    const [undated] = buildClubStatus({
      completions: [],
      officers: [],
      listedClubs: [listed()],
      round,
    });
    expect(undated.officialAsOf).toBeNull();
  });

  test("puts the clubs furthest from four first, then by name, the no-club bucket last", () => {
    const four = ["Club President", "Club Secretary", "Club Treasurer", "Sergeant at Arms"];
    const rows = buildClubStatus({
      completions: [
        ...four.map((officerRole, index) =>
          completion({ userId: `g${index}`, clubNumber: "1", clubName: "Goal Club", officerRole }),
        ),
        completion({ userId: "h", clubNumber: "2", clubName: "Half Club" }),
        completion({ userId: "n", clubNumber: null, clubName: null }),
      ],
      officers: [],
      listedClubs: [
        listed({
          clubNumber: "3",
          clubName: "Zulu Club",
          officersTrained: { round1: 0, round2: 0 },
        }),
        listed({
          clubNumber: "4",
          clubName: "Alpha Club",
          officersTrained: { round1: 0, round2: 0 },
        }),
      ],
      round,
    });
    expect(rows.map((row) => row.clubName)).toEqual([
      "Alpha Club",
      "Zulu Club",
      "Half Club",
      "Goal Club",
      null,
    ]);
    expect(rows[3].meetsGoal).toBe(true);
    expect(rows[3].needed).toBe(0);
    expect(rows[4].clubNumber).toBeNull();
    expect(rows[4].needed).toBe(0);
  });

  test("matches club numbers with and without leading zeros", () => {
    const rows = buildClubStatus({
      completions: [completion({ clubNumber: "001234" })],
      officers: [officer()],
      round,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].clubNumber).toBe("1234");
  });

  test("onlyClubs keeps the given clubs", () => {
    const rows = buildClubStatus({
      completions: [],
      officers: [],
      listedClubs: [listed({ clubNumber: "1" }), listed({ clubNumber: "2" })],
      round,
    });
    expect(onlyClubs(rows, ["0002"]).map((row) => row.clubNumber)).toEqual(["2"]);
  });

  test("summary counts clubs at risk and with nobody trained", () => {
    const rows = buildClubStatus({
      completions: [completion(), completion({ userId: "n", clubNumber: null })],
      officers: [officer()],
      listedClubs: [listed()],
      round,
    });
    expect(summarizeClubStatus(rows)).toEqual({
      clubs: 2,
      clubsMeetingGoal: 0,
      clubsAtRisk: 2,
      clubsWithNoneTrained: 1,
      officersOutstanding: 1,
    });
  });
});

describe("districtsToList", () => {
  test("uses the filter's district, else every district TLI knows", () => {
    expect(districtsToList({ district: " 74 " }, [], [])).toEqual(["74"]);
    expect(
      districtsToList(
        {},
        [{ district: "9" }, { district: null }],
        [{ district: "74" }, { district: "9" }],
      ),
    ).toEqual(["9", "74"]);
    const many = Array.from({ length: 9 }, (_, index) => ({ district: String(index + 1) }));
    expect(districtsToList(undefined, many, [])).toHaveLength(MAX_LISTED_DISTRICTS);
  });
});

describe("clubStatusCsv", () => {
  test("keeps the old columns and adds status, needs and Toastmasters' count", () => {
    const rows = buildClubStatus({
      completions: [
        completion({ name: "=Ann" }),
        completion({ userId: "u2", name: "Bob", officerRole: "Area Director" }),
      ],
      officers: [officer({ name: "Cy Sec", startedOfficerTraining: true })],
      listedClubs: [listed({ clubNumber: "1234", officersTrained: { round1: 2, round2: null } })],
      round,
    });
    const [header, row] = clubStatusCsv(rows, "Round 1").split("\r\n");
    const columns = header.split(",");
    expect(columns.slice(0, 9)).toEqual([
      '"Round"',
      '"Club number"',
      '"Club name"',
      '"District"',
      '"Division"',
      '"Area"',
      '"Roles trained"',
      '"Meets goal"',
      '"Club President"',
    ]);
    expect(columns).toHaveLength(9 + CLUB_OFFICER_ROLES.length + 4 + CLUB_OFFICER_ROLES.length + 2);
    expect(columns.at(-1)).toBe('"Goal counted by"');
    expect(header).toContain('"Club Secretary status"');
    expect(header).toContain('"Toastmasters count"');
    expect(row).toContain('"1/7"');
    expect(row).toContain('"No"');
    expect(row).toContain('"\'=Ann #100"');
    expect(row).toContain('"Bob #100 (Area Director)"');
    // Needs 2: Toastmasters' 2 is higher than TLI's 1.
    expect(row).toContain('"2"');
    expect(row.endsWith('"Toastmasters"')).toBe(true);
    expect(row).toContain('"In progress"');
    expect(row).toContain('"Not registered"');
    expect(row).toContain('"Cy Sec (Club Secretary, in progress)"');
  });

  test("can leave member numbers out", () => {
    const rows = buildClubStatus({
      completions: [completion(), completion({ userId: "u2", name: "Bob", officerRole: "Other" })],
      officers: [],
      round,
    });
    const csv = clubStatusCsv(rows, "Round 1", { memberNumbers: false });
    expect(csv).toContain('"Ann Smith"');
    expect(csv).toContain('"Bob (Other)"');
    expect(csv).not.toContain("#100");
  });
});

describe("leader view after and early in a round (9.4, 9.5)", () => {
  const rows = () =>
    buildClubStatus({
      completions: [completion()],
      officers: [
        officer({ userId: "o1", name: "Willem de Villiers", officerRole: "Club Secretary" }),
        officer({ userId: "o2", name: "Grace Adams", officerRole: "Club Treasurer" }),
      ],
      listedClubs: [listed({ clubNumber: "1234", division: "C", area: "1" })],
      round,
    });

  test("a finished round says a role wasn't trained in it, not today's status", () => {
    const secretary = rows()[0].roles.find((role) => role.role === "Club Secretary");
    if (!secretary) throw new Error("expected the role");
    expect(roleStatusLabel(secretary)).toBe("Registered, not started");
    expect(roleStatusLabel(secretary, true)).toBe(NOT_TRAINED_IN_ROUND);
    const president = rows()[0].roles.find((role) => role.role === "Club President");
    if (!president) throw new Error("expected the role");
    expect(roleStatusLabel(president, true)).toBe("Trained");
  });

  test("marks who trained last round, and lists everyone outstanding once", () => {
    const before = rows();
    expect(outstandingUserIds(before).sort()).toEqual(["o1", "o2"]);
    const [row] = markTrainedLastRound(before, new Map([["o1", "Round 1"]]));
    const people = outstandingOfficers(row);
    expect(people.find((person) => person.userId === "o1")?.trainedLastRound).toBe("Round 1");
    expect(people.find((person) => person.userId === "o2")?.trainedLastRound).toBeUndefined();
    expect(markTrainedLastRound(before, new Map())).toBe(before);
  });

  test("the CSV writes areas as C01, marks last round, and can add visits", () => {
    const marked = markTrainedLastRound(rows(), new Map([["o1", "Round 1"]]));
    const [header, line] = clubStatusCsv(marked, "Round 2", {
      memberNumbers: false,
      visits: new Map([["1234", { visitedOn: "14 Oct 2026", reportSent: true }]]),
    }).split("\r\n");
    expect(header.split(",").slice(-2)).toEqual(['"Visited on"', '"Visit report sent"']);
    expect(line).toContain('"C01"');
    expect(line).toContain(
      '"Willem de Villiers (Club Secretary, registered, not started, trained in Round 1, not yet this round)',
    );
    expect(line.endsWith('"14 Oct 2026","Yes"')).toBe(true);

    const finished = clubStatusCsv(marked, "Round 1", { finished: true });
    expect(finished).toContain(`"${NOT_TRAINED_IN_ROUND}"`);
    expect(finished).not.toContain("Willem");
    expect(finished.split("\r\n")[0]).not.toContain("Visited on");
  });
});

describe("in-person training credits", () => {
  const credited = (overrides: Partial<ReportCompletion> = {}) =>
    completion({
      userId: "o1",
      name: "Bob Jones",
      officerRole: "Club Secretary",
      courseTitle: "Trained in person",
      credit: { reason: "TLI Durban" },
      ...overrides,
    });

  test("count as trained, show as in person and aren't outstanding", () => {
    const [row] = buildClubStatus({
      completions: [completion(), credited()],
      officers: [officer()],
      round,
    });
    const secretary = role(row, "Club Secretary");
    expect(secretary.status).toBe("trained");
    expect(secretary.outstanding).toEqual([]);
    expect(secretary.trained[0].inPerson).toEqual(["TLI Durban"]);
    expect(secretary.trained[0].courses).toEqual([]);
    expect(roleStatusLabel(secretary)).toBe("Trained (in person)");
    expect(roleStatusLabel(role(row, "Club President"))).toBe("Trained");
    expect(row.trainedCount).toBe(2);
    expect(trainedRoleCounts(row)).toEqual({ online: 1, inPerson: 1, total: 2 });
    expect(outstandingOfficers(row)).toEqual([]);
  });

  test("a role with someone trained online too counts as online", () => {
    const [row] = buildClubStatus({
      completions: [credited(), completion({ userId: "u9", officerRole: "Club Secretary" })],
      officers: [],
      round,
    });
    expect(trainedInPersonOnly(role(row, "Club Secretary"))).toBe(false);
    expect(trainedRoleCounts(row)).toEqual({ online: 1, inPerson: 0, total: 1 });
  });

  test("are marked in the CSV", () => {
    const rows = buildClubStatus({ completions: [credited()], officers: [], round });
    const [header, line] = clubStatusCsv(rows, "Round 1").split("\r\n");
    expect(header.endsWith('"Roles trained in person","Goal counted by"')).toBe(true);
    expect(line).toContain('"Bob Jones #100 [in person]"');
    expect(line).toContain('"Trained (in person)"');
    expect(line.endsWith('"1","TLI"')).toBe(true);
  });
});

describe("more than one officer role per person", () => {
  test("a completion counts for each role in its snapshot, so one person fills two of seven", () => {
    const [row] = buildClubStatus({
      completions: [
        completion({
          userId: "sec",
          name: "Sam Lee",
          officerRole: "Club Secretary",
          additionalOfficerRoles: ["Club Treasurer"],
        }),
      ],
      officers: [],
      round,
    });
    expect(role(row, "Club Secretary").status).toBe("trained");
    expect(role(row, "Club Treasurer").status).toBe("trained");
    expect(row.trainedCount).toBe(2);
    expect(row.otherCompletions).toEqual([]);
  });

  test("a district role with an additional club role counts for the club role", () => {
    const [row] = buildClubStatus({
      completions: [
        completion({
          officerRole: "Area Director",
          additionalOfficerRoles: ["Club President"],
        }),
      ],
      officers: [],
      round,
    });
    expect(role(row, "Club President").status).toBe("trained");
    expect(row.trainedCount).toBe(1);
    expect(row.otherCompletions).toEqual([]);
  });

  test("outstanding for each role on the profile, but counted once as a person", () => {
    const rows = buildClubStatus({
      completions: [],
      officers: [
        officer({
          officerRole: "Club Secretary",
          additionalOfficerRoles: ["Club Treasurer"],
          startedOfficerTraining: true,
        }),
      ],
      round,
    });
    const [row] = rows;
    expect(role(row, "Club Secretary").status).toBe("in_progress");
    expect(role(row, "Club Treasurer").status).toBe("in_progress");
    expect(outstandingOfficers(row)).toHaveLength(2);
    expect(outstandingPeople(row)).toEqual([
      {
        userId: "o1",
        name: "Bob Jones",
        role: "Club Secretary",
        status: "in_progress",
        roles: ["Club Secretary", "Club Treasurer"],
      },
    ]);
    expect(summarizeClubStatus(rows).officersOutstanding).toBe(1);
  });

  test("the CSV names every role of a completion that doesn't count", () => {
    const rows = buildClubStatus({
      completions: [
        completion({ officerRole: "Area Director", additionalOfficerRoles: ["Other"] }),
      ],
      officers: [],
      round,
    });
    expect(clubStatusCsv(rows, "Round")).toContain("Ann Smith #100 (Area Director + Other)");
  });
});

describe("goal 9 by the higher count (backlog 8.2)", () => {
  test("goalCount: Toastmasters' count only when it's higher", () => {
    expect(goalCount(1, 7)).toEqual({ count: 7, source: "toastmasters" });
    expect(goalCount(3, 2)).toEqual({ count: 3, source: "tli" });
    expect(goalCount(2, 2)).toEqual({ count: 2, source: "tli" });
    expect(goalCount(2, null)).toEqual({ count: 2, source: "tli" });
    // Never more than the seven roles.
    expect(goalCount(0, 9)).toEqual({ count: 7, source: "toastmasters" });
  });

  test("a club Toastmasters counts at 4 or more meets the goal, whatever TLI has", () => {
    // Round 1 ends 31 August: the listing's round1 figure applies.
    const [row] = buildClubStatus({
      completions: [completion({ clubNumber: "777" })],
      officers: [],
      listedClubs: [listed({ officersTrained: { round1: 5, round2: 0 } })],
      round,
    });
    expect(row.trainedCount).toBe(1);
    expect(row).toMatchObject({
      goalCount: 5,
      goalSource: "toastmasters",
      needed: 0,
      meetsGoal: true,
    });
    expect(goalStatusLabel(row)).toBe("Meets goal by Toastmasters' count");
  });

  test("needed counts from the higher figure; TLI ahead of a lagging report keeps TLI's", () => {
    const [behind] = buildClubStatus({
      completions: [completion({ clubNumber: "777" })],
      officers: [],
      listedClubs: [listed({ officersTrained: { round1: 2, round2: 0 } })],
      round,
    });
    expect(behind).toMatchObject({ goalCount: 2, goalSource: "toastmasters", needed: 2 });
    expect(goalStatusLabel(behind)).toBe("Needs 2 more by Toastmasters' count");

    const roles = ["Club President", "Club Secretary", "Club Treasurer"];
    const [ahead] = buildClubStatus({
      completions: roles.map((officerRole, index) =>
        completion({ userId: `a${index}`, clubNumber: "777", officerRole }),
      ),
      officers: [],
      listedClubs: [listed({ officersTrained: { round1: 1, round2: 0 } })],
      round,
    });
    expect(ahead).toMatchObject({ goalCount: 3, goalSource: "tli", needed: 1, meetsGoal: false });
    expect(goalStatusLabel(ahead)).toBe("Needs 1 more");
  });

  test("a finished round says met or missed", () => {
    const row = { meetsGoal: false, needed: 2, goalSource: "toastmasters" as const };
    expect(goalStatusLabel(row, true)).toBe("Missed by 2 (Toastmasters' count)");
    expect(goalStatusLabel({ ...row, goalSource: "tli" }, true)).toBe("Missed by 2");
    expect(goalStatusLabel({ meetsGoal: true, needed: 0, goalSource: "tli" }, true)).toBe(
      "Met goal",
    );
  });
});
