import { describe, expect, test } from "bun:test";

import {
  type AnnouncementLearner,
  announcementBlock,
  buildCourseAnnouncementEmail,
  courseAnnouncementSummary,
  matchingRoles,
  planAnnouncement,
  rolesAudience,
} from "./course-announcement";

function learner(overrides: Partial<AnnouncementLearner> = {}): AnnouncementLearner {
  return {
    id: "u1",
    name: "Sipho Ndlovu",
    email: "sipho@example.test",
    emailReminders: true,
    enrolled: false,
    officerRole: "Club Treasurer",
    additionalOfficerRoles: [],
    ...overrides,
  };
}

describe("course announcements (9.6)", () => {
  test("goes to learners in the roles who haven't opened it and have reminders on", () => {
    const plan = planAnnouncement(
      [
        learner(),
        learner({
          id: "u2",
          officerRole: "Club Secretary",
          additionalOfficerRoles: ["Club Treasurer"],
        }),
        learner({ id: "u3", enrolled: true }),
        learner({ id: "u4", emailReminders: false }),
        learner({ id: "u5", officerRole: "Club President" }),
      ],
      ["Club Treasurer"],
    );
    expect(plan.recipients.map((item) => [item.id, item.roles])).toEqual([
      ["u1", ["Club Treasurer"]],
      ["u2", ["Club Treasurer"]],
    ]);
    expect(plan).toMatchObject({ alreadyStarted: 1, optedOut: 1 });
    expect(matchingRoles({ officerRole: "Club President" }, ["Club Treasurer"])).toEqual([]);
  });

  test("names the audience in plurals", () => {
    expect(rolesAudience(["Club Treasurer"])).toBe("Club Treasurers");
    expect(rolesAudience(["Club President", "Vice President Education", "Club Secretary"])).toBe(
      "Club Presidents, Vice Presidents Education and Club Secretaries",
    );
    expect(rolesAudience(["Sergeant at Arms", "Area Director"])).toBe(
      "Sergeants at Arms and Area Directors",
    );
  });

  test("only a published course with roles, once", () => {
    const base = { published: true, targetRoles: ["Club Treasurer"], announcedAt: null };
    expect(announcementBlock(base)).toBeNull();
    expect(announcementBlock({ ...base, published: false })).toBe("draft");
    expect(announcementBlock({ ...base, targetRoles: [] })).toBe("no_roles");
    expect(announcementBlock({ ...base, announcedAt: new Date() })).toBe("announced");
  });

  test("the email links to the course and says why it was sent", () => {
    const email = buildCourseAnnouncementEmail({
      learner: { name: "Sipho Ndlovu", roles: ["Club Treasurer"] },
      course: {
        title: "Treasurer: Club Finances",
        slug: "treasurer-club-finances",
        objectives: "Keep the club's books.",
        officerTraining: true,
      },
      roundLine: "It counts as officer training for Round 2 if you finish by 28 February 2027.",
      senderName: "Lerato Mahlangu",
      origin: "https://tli.example/",
      unsubscribeUrl: "https://tli.example/unsubscribe?token=x",
    });
    expect(email.subject).toBe("New on TLI Training: Treasurer: Club Finances");
    expect(email.text).toContain("Hi Sipho,");
    expect(email.text).toContain("a new course for Club Treasurer on TLI Training");
    expect(email.text).toContain("Keep the club's books.");
    expect(email.text).toContain("Round 2 if you finish by 28 February 2027");
    expect(email.text).toContain("https://tli.example/courses/treasurer-club-finances");
    expect(email.text).toContain("Lerato Mahlangu sent this through TLI Training");
    expect(email.text).toContain("https://tli.example/unsubscribe?token=x");
  });

  test("the audit summary has counts only", () => {
    expect(
      courseAnnouncementSummary({
        title: "T",
        sent: 12,
        failed: 1,
        alreadyStarted: 2,
        optedOut: 0,
      }),
    ).toBe('Announced "T" to 12 learners. 1 failed, 2 skipped (already started).');
  });
});
