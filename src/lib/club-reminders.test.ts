import { describe, expect, test } from "bun:test";

import {
  buildClubReminderEmail,
  CLUB_REMINDER_INTERVAL_DAYS,
  clubReminderActions,
  clubReminderSummary,
  clubWhatsAppMessage,
  daysAgoLabel,
  firstName,
  lastRemindedLabel,
  nextReminderAt,
  remindedPeopleLabel,
  reminderStateLabel,
  shortName,
} from "./club-reminders";
import { buildClubStatus } from "./club-status";

const DAY = 24 * 60 * 60 * 1000;

describe("rate limit", () => {
  const now = new Date("2026-11-26T12:00:00Z");

  test("allows a club never reminded, or reminded long enough ago", () => {
    expect(nextReminderAt(null, now)).toBeNull();
    const old = new Date(now.getTime() - CLUB_REMINDER_INTERVAL_DAYS * DAY);
    expect(nextReminderAt({ createdAt: old }, now)).toBeNull();
  });

  test("blocks until the interval has passed", () => {
    const recent = new Date(now.getTime() - DAY);
    expect(nextReminderAt({ createdAt: recent }, now)).toEqual(
      new Date(recent.getTime() + CLUB_REMINDER_INTERVAL_DAYS * DAY),
    );
  });
});

describe("labels", () => {
  const now = new Date("2026-11-26T12:00:00Z");

  test("days ago in calendar days", () => {
    expect(daysAgoLabel(new Date("2026-11-26T01:00:00Z"), now)).toBe("today");
    expect(daysAgoLabel(new Date("2026-11-25T23:00:00Z"), now)).toBe("yesterday");
    expect(daysAgoLabel(new Date("2026-11-23T12:00:00Z"), now)).toBe("3 days ago");
    // 23:30 UTC on the 25th is already the 26th in Johannesburg.
    expect(daysAgoLabel(new Date("2026-11-25T23:30:00Z"), now, "Africa/Johannesburg")).toBe(
      "today",
    );
  });

  test("last reminded names when and who", () => {
    const label = lastRemindedLabel(
      { createdAt: new Date("2026-11-24T09:05:00Z"), sentByName: "Ann Admin" },
      now,
    );
    expect(label).toStartWith("Last reminded 2 days ago (24 Nov 2026");
    expect(label).toEndWith("by Ann Admin");
  });

  test("first names only", () => {
    expect(firstName("  Thandi  Mokoena ")).toBe("Thandi");
  });
});

const [club] = buildClubStatus({
  completions: [
    {
      userId: "t",
      name: "Trained Person",
      memberNumber: "1",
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
  ],
  round: { endsOn: new Date("2026-08-31Z") },
});

describe("clubWhatsAppMessage", () => {
  const message = clubWhatsAppMessage({
    club,
    roundName: "June–August 2026",
    roundEndsOn: new Date("2026-08-31Z"),
    url: "https://tli.example.test",
  });

  test("names the club, round, how many more and the link", () => {
    expect(message).toContain("Hi Speakers Corner officers!");
    expect(message).toContain("June–August 2026");
    expect(message).toContain("31 August 2026");
    expect(message).toContain("need 3 more");
    expect(message).toContain("https://tli.example.test");
  });

  test("lists outstanding roles by first name only, and skips trained roles", () => {
    expect(message).toContain("- Club Secretary: Sipho");
    expect(message).not.toContain("Ndlovu");
    expect(message).toContain("- Sergeant at Arms: not signed up yet");
    expect(message).not.toContain("Club President");
    expect(message).not.toContain("Trained Person");
  });
});

describe("buildClubReminderEmail", () => {
  const email = buildClubReminderEmail({
    officer: { name: "Sipho Ndlovu", role: "Club Secretary", status: "in_progress" },
    club,
    roundName: "June–August 2026",
    roundEndsOn: new Date("2026-08-31Z"),
    senderName: "Ann Admin",
    origin: "https://tli.example.test/",
    unsubscribeUrl: "https://tli.example.test/unsubscribe?token=abc",
  });

  test("says how many more the club needs and links to training and unsubscribe", () => {
    expect(email.subject).toBe("Speakers Corner needs 3 more officers trained by 31 August 2026");
    expect(email.text).toContain("Hi Sipho,");
    expect(email.text).toContain("You've started officer training as Club Secretary.");
    expect(email.text).toContain("https://tli.example.test/dashboard");
    expect(email.text).toContain(
      "Unsubscribe from reminders: https://tli.example.test/unsubscribe?token=abc",
    );
    expect(email.text).toContain("Ann Admin sent this reminder");
    expect(email.html).toContain("Officer training reminder");
  });
});

describe("clubReminderSummary", () => {
  test("counts, not names", () => {
    expect(clubReminderSummary({ club, roundName: "R1", sent: 1, failed: 0, optedOut: 2 })).toBe(
      'Reminded 1 officer of Speakers Corner (#1234) about officer training for "R1". 2 skipped (reminders off).',
    );
  });
});

describe("clubReminderActions", () => {
  const round = {
    id: "r1",
    name: "June–August 2026",
    startsOn: new Date("2026-06-01Z"),
    endsOn: new Date("2026-08-31Z"),
  };
  const base = { club, round, timeZone: "UTC", origin: "https://tli.example.test" };

  test("on during the open round, with the endpoint passed through", () => {
    const actions = clubReminderActions({
      ...base,
      last: null,
      now: new Date("2026-07-15T10:00:00Z"),
      endpoint: "/api/leader/clubs/reminders",
    });
    expect(actions).toMatchObject({
      roundId: "r1",
      canRemind: true,
      disabledReason: null,
      lastReminded: null,
      endpoint: "/api/leader/clubs/reminders",
    });
    expect(actions.whatsAppMessage).toContain("Sipho");
  });

  test("off outside the round and while rate-limited", () => {
    expect(
      clubReminderActions({ ...base, last: null, now: new Date("2026-09-15T10:00:00Z") })
        .disabledReason,
    ).toBe("Reminders can be sent while the round is open.");
    const now = new Date("2026-07-15T10:00:00Z");
    const rateLimited = clubReminderActions({
      ...base,
      last: { createdAt: new Date(now.getTime() - DAY), sentByName: "Ann", recipients: 1 },
      now,
    });
    expect(rateLimited.canRemind).toBe(false);
    expect(rateLimited.rateLimited).toBe(true);
    expect(rateLimited.lastReminded).toBe("Reminded yesterday by Ann · again from 17 Jul");
    expect("endpoint" in rateLimited).toBe(false);
  });
});

describe("buildClubReminderEmail with several roles", () => {
  test("names every role the person is outstanding for", () => {
    const email = buildClubReminderEmail({
      officer: {
        name: "Sipho Ndlovu",
        role: "Club Secretary",
        roles: ["Club Secretary", "Club Treasurer"],
        status: "registered",
      },
      club,
      roundName: "June–August 2026",
      roundEndsOn: new Date("2026-08-31Z"),
      senderName: "Ann Admin",
      origin: "https://tli.example.test/",
      unsubscribeUrl: "https://tli.example.test/unsubscribe?token=abc",
    });
    expect(email.text).toContain("You're listed as Club Secretary and Club Treasurer");
  });
});

describe("reminderStateLabel", () => {
  const now = new Date("2026-11-27T12:00:00Z");

  test("says just now and by you for the viewer's own reminder, with when it can be sent again", () => {
    expect(
      reminderStateLabel({
        last: {
          createdAt: new Date(now.getTime() - 60_000),
          sentByName: "Rajesh Naidoo",
          sentById: "u1",
        },
        viewerId: "u1",
        now,
      }),
    ).toBe("Reminded just now by you · again from 30 Nov");
  });

  test("names someone else by first name and initial", () => {
    expect(
      reminderStateLabel({
        last: {
          createdAt: new Date(now.getTime() - 2 * DAY),
          sentByName: "Ann Peters",
          sentById: "u2",
        },
        viewerId: "u1",
        now,
      }),
    ).toBe("Reminded 2 days ago by Ann P. · again from 28 Nov");
  });

  test("says 'Last reminded' once the club can be reminded again", () => {
    expect(
      reminderStateLabel({
        last: { createdAt: new Date(now.getTime() - 5 * DAY), sentByName: "Ann Peters" },
        now,
      }),
    ).toBe("Last reminded 5 days ago by Ann P.");
  });
});

describe("remindedPeopleLabel", () => {
  test("short names with every role", () => {
    expect(
      remindedPeopleLabel([
        { name: "Ann Peters", roles: ["Club President"] },
        { name: "Nomsa Dlamini", roles: ["Club Secretary", "Club Treasurer"] },
      ]),
    ).toBe("Ann P. (Club President), Nomsa D. (Club Secretary and Club Treasurer)");
    expect(shortName("Cher")).toBe("Cher");
  });

  test("keeps surname particles (8.8)", () => {
    expect(shortName("Pieter van der Merwe")).toBe("Pieter van der M.");
    expect(shortName("Anri du Plessis")).toBe("Anri du P.");
    expect(shortName("Jan de Villiers")).toBe("Jan de V.");
    expect(shortName("Mary Anne Smith")).toBe("Mary S.");
    // A first name that happens to be a particle stays the first name.
    expect(shortName("De Wet")).toBe("De W.");
  });
});

describe("clubReminderActions with nobody to remind", () => {
  test("says there is nobody outstanding", () => {
    const [empty] = buildClubStatus({
      completions: [],
      officers: [],
      listedClubs: [
        {
          clubNumber: "55",
          clubName: "Quiet Club",
          district: "74",
          division: "D",
          area: "01",
          status: "Active",
          officersTrained: { round1: 0, round2: 0 },
          fiscalYear: null,
        },
      ],
      round: { endsOn: new Date("2026-08-31Z") },
    });
    const actions = clubReminderActions({
      club: empty,
      round: {
        id: "r1",
        name: "R1",
        startsOn: new Date("2026-06-01Z"),
        endsOn: new Date("2026-08-31Z"),
      },
      last: null,
      now: new Date("2026-07-15T10:00:00Z"),
      timeZone: "UTC",
      origin: "https://tli.example.test",
    });
    expect(actions).toMatchObject({ outstanding: 0, canRemind: false, rateLimited: false });
  });
});
