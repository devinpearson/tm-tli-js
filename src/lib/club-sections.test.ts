import { describe, expect, test } from "bun:test";

import {
  areaLabel,
  closestToGoalClubs,
  clubSection,
  clubStatusLabel,
  nobodyOnTli,
  registrationInviteMessage,
  registrationUrl,
  sectionClubs,
} from "./club-sections";
import { buildClubStatus, type ClubOfficer } from "./club-status";
import type { ListedClub } from "./clubs";
import { CLUB_OFFICER_ROLES, type ReportCompletion } from "./training-rounds";

const round = { endsOn: new Date("2026-08-31T00:00:00Z") };

let people = 0;

function trained(clubNumber: string, roles: number): ReportCompletion[] {
  return CLUB_OFFICER_ROLES.slice(0, roles).map((role) => {
    people += 1;
    return {
      userId: `t${people}`,
      name: `Trained ${people}`,
      memberNumber: String(people),
      clubNumber,
      clubName: `Club ${clubNumber}`,
      district: "74",
      division: "D",
      area: "01",
      officerRole: role,
      courseTitle: "Officer Essentials",
      completedAt: new Date("2026-07-10T10:00:00Z"),
    };
  });
}

function officer(clubNumber: string, role: string, started = false): ClubOfficer {
  people += 1;
  return {
    userId: `o${people}`,
    name: `Officer ${people}`,
    clubNumber,
    clubName: `Club ${clubNumber}`,
    district: "74",
    division: "D",
    area: "01",
    officerRole: role,
    startedOfficerTraining: started,
  };
}

function listed(clubNumber: string, clubName: string, area = "01"): ListedClub {
  return {
    clubNumber,
    clubName,
    district: "74",
    division: "D",
    area,
    status: "Active",
    officersTrained: { round1: 2, round2: 0 },
    fiscalYear: null,
  };
}

/**
 * 100: 4 trained (at the goal). 200: 3 trained, nobody outstanding (1 short). 300: 1 trained and
 * a registered Secretary (outstanding). 400: 2 trained, two outstanding. 500: 1 trained, nobody
 * else on TLI (3 short, nothing outstanding: "other"). 600 and 700: listed, nobody on TLI.
 */
function rows() {
  return buildClubStatus({
    completions: [
      ...trained("100", 4),
      ...trained("200", 3),
      ...trained("300", 1),
      ...trained("400", 2),
      ...trained("500", 1),
      ...trained("", 1),
    ],
    officers: [
      officer("300", "Club Secretary"),
      officer("400", "Club Secretary", true),
      officer("400", "Club Treasurer"),
    ],
    listedClubs: [listed("700", "Zulu Club", "02"), listed("600", "Alpha Club", "02")],
    round,
  });
}

function numbers(items: { clubNumber: string | null }[]) {
  return items.map((row) => row.clubNumber);
}

describe("areaLabel", () => {
  test("names the area with its division, since every division has an Area 01", () => {
    expect(areaLabel({ division: "D", area: "01" })).toBe("Area D01");
    expect(areaLabel({ division: "d", area: "1" })).toBe("Area D01");
  });

  test("falls back to the area alone, and nothing without an area", () => {
    expect(areaLabel({ division: null, area: "01" })).toBe("Area 01");
    expect(areaLabel({ division: "D", area: null })).toBeNull();
    expect(areaLabel({ division: "D", area: " " })).toBeNull();
  });
});

describe("clubStatusLabel", () => {
  test("explains Toastmasters' club statuses; nothing for an active club", () => {
    expect(clubStatusLabel("Low")).toBe("Low membership (under 8 members)");
    expect(clubStatusLabel("Suspended")).toBe("Suspended by Toastmasters");
    expect(clubStatusLabel("Ineligible")).toBe("Ineligible (dues not paid)");
    expect(clubStatusLabel("Chartered")).toBe("Toastmasters status: Chartered");
    expect(clubStatusLabel("Active")).toBeNull();
    expect(clubStatusLabel(null)).toBeNull();
  });
});

describe("sectionClubs", () => {
  test("splits clubs into act now, at the goal, nobody on TLI yet and other", () => {
    const sections = sectionClubs(rows(), (row) => row);
    expect(numbers(sections.actNow)).toEqual(["200", "400", "300"]);
    expect(numbers(sections.atGoal)).toEqual(["100"]);
    expect(numbers(sections.nobodyYet)).toEqual(["600", "700"]);
    expect(numbers(sections.other)).toEqual(["500", null]);
  });

  test("orders act now by fewest needed, then most people outstanding", () => {
    const all = buildClubStatus({
      completions: [...trained("810", 2), ...trained("820", 2)],
      officers: [
        officer("810", "Club Secretary"),
        officer("820", "Club Secretary"),
        officer("820", "Club Treasurer"),
      ],
      round,
    });
    expect(numbers(sectionClubs(all, (row) => row).actNow)).toEqual(["820", "810"]);
  });

  test("works on wrapped items", () => {
    const items = rows().map((club) => ({ club }));
    const sections = sectionClubs(items, (item) => item.club);
    expect(sections.atGoal[0].club.clubNumber).toBe("100");
  });

  test("a club with only registered, unstarted officers and nothing trained isn't 'nobody'", () => {
    const [row] = buildClubStatus({
      completions: [],
      officers: [officer("900", "Club President")],
      round,
    });
    expect(nobodyOnTli(row)).toBe(false);
    expect(clubSection(row)).toBe("act_now");
  });
});

describe("closestToGoalClubs", () => {
  test("lists quick wins: below the goal, someone on TLI first, fewest needed first", () => {
    expect(numbers(closestToGoalClubs(rows()))).toEqual(["200", "400", "300", "500", "600"]);
    expect(numbers(closestToGoalClubs(rows(), 2))).toEqual(["200", "400"]);
  });
});

describe("registration invite", () => {
  test("links to the registration page and names the round and goal", () => {
    expect(registrationUrl("https://tli.example.test/")).toBe("https://tli.example.test/register");
    const message = registrationInviteMessage({
      roundName: "Round 2",
      roundEndsOn: new Date("2027-02-28T00:00:00Z"),
      origin: "https://tli.example.test",
    });
    expect(message).toContain("Round 2 is open until 28 February 2027");
    expect(message).toContain("4 of your 7 club officers");
    expect(message).toEndWith("https://tli.example.test/register");
  });
});
