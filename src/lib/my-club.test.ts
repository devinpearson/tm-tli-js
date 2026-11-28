import { describe, expect, test } from "bun:test";

import { buildClubStatus } from "./club-status";
import {
  buildMyClubView,
  CLUB_REMINDER_SENDER_ROLES,
  canRemindOwnClub,
  canViewClub,
  clubAccess,
  clubProgressLabel,
  emptyClubRow,
  previousRound,
  shortName,
} from "./my-club";

describe("shortName", () => {
  test("first name and last initial", () => {
    expect(shortName("Pat President")).toBe("Pat P.");
    // Surname particles stay (backlog 8.8).
    expect(shortName("  Thandi   van der  merwe ")).toBe("Thandi van der M.");
  });

  test("a single name stays, nothing stays nothing", () => {
    expect(shortName("Cher")).toBe("Cher");
    expect(shortName("   ")).toBe("");
    expect(shortName(null)).toBe("");
  });
});

describe("canViewClub", () => {
  test("needs a club number and a club officer role", () => {
    expect(canViewClub({ clubNumber: "001234", officerRole: "club president" })).toBe(true);
    expect(clubAccess({ clubNumber: "001234", officerRole: "Club President" })).toEqual({
      allowed: true,
      clubNumber: "1234",
      role: "Club President",
    });
  });

  test("says what's missing", () => {
    expect(clubAccess({ clubNumber: null, officerRole: "Club President" })).toEqual({
      allowed: false,
      missing: ["club"],
    });
    expect(clubAccess({ clubNumber: "1234", officerRole: "District Director" })).toEqual({
      allowed: false,
      missing: ["officer_role"],
    });
    expect(clubAccess({ clubNumber: "not a club", officerRole: null })).toEqual({
      allowed: false,
      missing: ["club", "officer_role"],
    });
    expect(canViewClub(null)).toBe(false);
  });
});

describe("clubProgressLabel", () => {
  test("how many more, or the goal reached", () => {
    expect(clubProgressLabel({ trainedCount: 1, needed: 3 })).toBe("1 of 7 trained, needs 3 more");
    expect(clubProgressLabel({ trainedCount: 5, needed: 0 })).toBe("5 of 7 trained, goal reached");
  });
});

describe("buildMyClubView", () => {
  const round = {
    id: "r1",
    name: "June–August 2026",
    startsOn: new Date("2026-06-01Z"),
    endsOn: new Date("2026-08-31Z"),
  };
  const [row] = buildClubStatus({
    completions: [
      {
        userId: "t",
        name: "Trained Person",
        memberNumber: "PN-1",
        clubNumber: "1234",
        clubName: "Speakers Corner",
        district: "74",
        division: "A",
        area: "01",
        officerRole: "Club President",
        courseTitle: "Essentials",
        completedAt: new Date("2026-07-10Z"),
      },
    ],
    officers: [
      {
        userId: "s",
        name: "Sipho Ndlovu",
        clubNumber: "1234",
        clubName: "Speakers Corner",
        district: "74",
        division: "A",
        area: "01",
        officerRole: "Club Secretary",
        startedOfficerTraining: true,
      },
      {
        userId: "v",
        name: "Vera Viewer",
        clubNumber: "1234",
        clubName: "Speakers Corner",
        district: "74",
        division: "A",
        area: "01",
        officerRole: "Club Treasurer",
        startedOfficerTraining: false,
      },
    ],
    round,
  });
  const view = buildMyClubView({
    row,
    clubNumber: "1234",
    viewerId: "v",
    round,
    origin: "https://tli.example.test",
    now: new Date("2026-08-01T12:00:00Z"),
  });

  test("the seven roles with short names and plain statuses", () => {
    expect(view.roles.map((role) => role.role)).toHaveLength(7);
    const byRole = Object.fromEntries(view.roles.map((role) => [role.role, role]));
    expect(byRole["Club President"]).toMatchObject({
      label: "Done",
      people: [{ name: "Trained P.", you: false }],
    });
    expect(byRole["Club Secretary"]).toMatchObject({
      label: "Started",
      people: [{ name: "Sipho N.", you: false }],
    });
    expect(byRole["Club Treasurer"]).toMatchObject({
      label: "Not started",
      people: [{ name: "Vera V.", you: true }],
    });
    expect(byRole["Sergeant at Arms"]).toMatchObject({ label: "Nobody registered", people: [] });
  });

  test("counts, round and the WhatsApp message", () => {
    expect(view).toMatchObject({
      clubNumber: "1234",
      clubName: "Speakers Corner",
      trainedCount: 1,
      total: 7,
      needed: 3,
      meetsGoal: false,
      round: { id: "r1", name: "June–August 2026" },
    });
    expect(view.round.endsLabel).toStartWith("ends 31 August 2026");
    expect(view.whatsAppMessage).toContain("Hi Speakers Corner officers!");
    expect(view.whatsAppMessage).toContain("https://tli.example.test");
  });

  test("carries no member numbers, full surnames or scores", () => {
    const text = JSON.stringify({ ...view, whatsAppMessage: "" });
    expect(text).not.toContain("PN-1");
    expect(text).not.toContain("Ndlovu");
    expect(text).not.toContain("Essentials");
    expect(text).not.toContain("2026-07-10");
  });

  test("an empty club needs four", () => {
    const empty = emptyClubRow("99", null);
    expect(empty.roles.every((role) => role.status === "not_registered")).toBe(true);
    expect(empty.needed).toBe(4);
  });
});

describe("additional roles and My club", () => {
  test("an additional club officer role gives access", () => {
    expect(
      clubAccess({
        clubNumber: "1234",
        officerRole: "Area Director",
        additionalOfficerRoles: ["Club Treasurer"],
      }),
    ).toEqual({ allowed: true, clubNumber: "1234", role: "Club Treasurer" });
    expect(canViewClub({ clubNumber: "1234", officerRole: "Area Director" })).toBe(false);
  });
});

describe("canRemindOwnClub (backlog 8.4)", () => {
  test("the President and VP Education of a club, main or additional role", () => {
    expect(CLUB_REMINDER_SENDER_ROLES).toEqual(["Club President", "Vice President Education"]);
    expect(canRemindOwnClub({ clubNumber: "1234", officerRole: "Club President" })).toBe(true);
    expect(
      canRemindOwnClub({
        clubNumber: "1234",
        officerRole: "Club Secretary",
        additionalOfficerRoles: ["Vice President Education"],
      }),
    ).toBe(true);
  });

  test("not other officers, or without a club", () => {
    expect(canRemindOwnClub({ clubNumber: "1234", officerRole: "Club Treasurer" })).toBe(false);
    expect(canRemindOwnClub({ clubNumber: null, officerRole: "Club President" })).toBe(false);
    expect(canRemindOwnClub(null)).toBe(false);
  });
});

describe("previousRound and last round's training (backlog 8.1)", () => {
  const r1 = {
    id: "r1",
    name: "Round 1",
    startsOn: new Date("2026-06-01Z"),
    endsOn: new Date("2026-08-31Z"),
  };
  const r2 = {
    id: "r2",
    name: "Round 2",
    startsOn: new Date("2026-11-27Z"),
    endsOn: new Date("2027-02-28Z"),
  };

  test("the round that ended last before this one began", () => {
    expect(previousRound([r2, r1], r2)?.id).toBe("r1");
    expect(previousRound([r1, r2], r1)).toBeNull();
  });

  test("an outstanding officer trained last round is marked", () => {
    const row = emptyClubRow("1234", "Speakers Corner");
    row.roles[1] = {
      ...row.roles[1],
      status: "registered",
      outstanding: [
        {
          userId: "p",
          name: "Pieter van der Merwe",
          role: row.roles[1].role,
          status: "registered",
        },
      ],
    };
    const view = buildMyClubView({
      row,
      clubNumber: "1234",
      viewerId: "p",
      round: r2,
      origin: "https://tli.example.test",
      now: new Date("2026-11-28Z"),
      trainedLastRound: new Map([["p", "Round 1"]]),
    });
    expect(view.roles[1].people).toEqual([
      { name: shortName("Pieter van der Merwe"), you: true, trainedLastRound: "Round 1" },
    ]);
  });
});
