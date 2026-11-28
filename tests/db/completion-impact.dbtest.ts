import { describe, expect, test } from "bun:test";
import type { User } from "@prisma/client";

import { listCertificatesForUser } from "@/lib/certificates";
import {
  completionImpact,
  completionImpactMessage,
  completionImpactSummary,
  loadCompletionImpact,
} from "@/lib/completion-impact";

import {
  createCompletion,
  createCourse,
  createUser,
  dayFromToday,
  prisma,
  signIn,
} from "./helpers";

/**
 * Club 1234 (Durban Umgeni) in the current round: Pat President is trained already; Nomsa is
 * Club Secretary and Club Treasurer. Once she finishes, the club is at 3 of 7.
 */
async function setUp() {
  await prisma.trainingRound.create({
    data: { name: "Round 2", startsOn: dayFromToday(-10), endsOn: dayFromToday(20) },
  });
  const course = await createCourse({ title: "Officer Essentials", officerTraining: true });
  const officer = (data: Partial<User>) =>
    createUser({ clubNumber: "1234", clubName: "Durban Umgeni", district: "74", ...data });
  const president = await officer({
    name: "Pat President",
    email: "pat.impact@example.test",
    officerRole: "Club President",
  });
  await createCompletion(president, course, new Date());
  const nomsa = await officer({
    name: "Nomsa Learner",
    email: "nomsa.impact@example.test",
    officerRole: "Club Secretary",
    additionalOfficerRoles: ["Club Treasurer"],
  });
  return { course, nomsa };
}

describe("What a completion counted for (course page loader)", () => {
  test("both roles count and the club's total includes them", async () => {
    const { course, nomsa } = await setUp();
    signIn(nomsa);
    const { completion } = await createCompletion(nomsa, course, new Date());
    // completeCourse snapshots the club's name too (the helper leaves it out).
    await prisma.courseCompletion.update({
      where: { id: completion.id },
      data: { clubName: "Durban Umgeni" },
    });

    const impact = await loadCompletionImpact(nomsa.id, course);
    expect(impact).toMatchObject({
      kind: "counted",
      roundName: "Round 2",
      roundOpen: true,
      roles: ["Club Secretary", "Club Treasurer"],
      clubNumber: "1234",
      clubName: "Durban Umgeni",
      club: { trainedCount: 3, total: 7, needed: 1, meetsGoal: false },
      clubLink: true,
    });
    expect(completionImpactMessage(impact)).toEqual({
      text: "Counted for Club Secretary and Club Treasurer in Round 2 · Durban Umgeni is now 3 of 7, needs 1 more.",
      link: { href: "/club", label: "See My club" },
    });

    // The certificate list shows the same snapshot, compactly and without the total.
    const [certificate] = await listCertificatesForUser(nomsa.id);
    expect(certificate.officerTraining).toBe(true);
    const rounds = await prisma.trainingRound.findMany();
    expect(
      completionImpactSummary(
        completionImpact({ completion: certificate, officerTraining: true, round: rounds[0] }),
      ),
    ).toBe("Counted for Club Secretary and Club Treasurer · Durban Umgeni · Round 2");
  });

  test("a course that isn't officer training says nothing", async () => {
    const { nomsa } = await setUp();
    signIn(nomsa);
    const other = await createCourse({ title: "Speech Basics", officerTraining: false });
    await createCompletion(nomsa, other, new Date());

    expect(await loadCompletionImpact(nomsa.id, other)).toBeNull();
    const certificate = (await listCertificatesForUser(nomsa.id))[0];
    expect(certificate.officerTraining).toBe(false);
  });

  test("no club officer role at completion: counted for the round, not for a club", async () => {
    const { course } = await setUp();
    const learner = await createUser({
      email: "no.role.impact@example.test",
      clubNumber: "1234",
      officerRole: null,
    });
    signIn(learner);
    await createCompletion(learner, course, new Date());

    const impact = await loadCompletionImpact(learner.id, course);
    expect(impact).toEqual({ kind: "no_club", roundName: "Round 2", missing: ["officer_role"] });
    expect(completionImpactMessage(impact)?.link).toEqual({
      href: "/profile",
      label: "Update your profile",
    });
  });

  test("finished outside a round", async () => {
    const { course, nomsa } = await setUp();
    signIn(nomsa);
    await createCompletion(nomsa, course, dayFromToday(-40));

    expect(await loadCompletionImpact(nomsa.id, course)).toEqual({ kind: "outside_round" });
  });
});
