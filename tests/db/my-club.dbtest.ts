import { describe, expect, test } from "bun:test";
import type { User } from "@prisma/client";

import { loadCanViewClub, loadMyClub } from "@/lib/my-club";

import {
  createCompletion,
  createCourse,
  createUser,
  dayFromToday,
  prisma,
  signIn,
  testState,
} from "./helpers";

/**
 * Club 1001 (Alpha Speakers): Pat President trained, Sam Secretary started, Tia Treasurer
 * registered. Club 1002: Eve Elsewhere, trained. The reports API isn't reachable (and isn't asked).
 */
async function setUp() {
  const round = await prisma.trainingRound.create({
    data: { name: "Current round", startsOn: dayFromToday(-10), endsOn: dayFromToday(20) },
  });
  const course = await createCourse({ title: "Officer Essentials", officerTraining: true });
  const officer = (clubNumber: string, data: Partial<User>) =>
    createUser({ clubNumber, clubName: "Alpha Speakers", district: "74", ...data });

  const president = await officer("1001", {
    name: "Pat President",
    email: "pat@example.test",
    memberNumber: "PN-900001",
    officerRole: "Club President",
  });
  await createCompletion(president, course, new Date());
  const secretary = await officer("1001", {
    name: "Sam Secretary",
    email: "sam@example.test",
    officerRole: "Club Secretary",
  });
  await prisma.courseProgress.create({
    data: { userId: secretary.id, courseId: course.id, status: "IN_PROGRESS" },
  });
  const treasurer = await officer("1001", {
    name: "Tia Treasurer",
    email: "tia@example.test",
    officerRole: "Club Treasurer",
  });
  const elsewhere = await officer("1002", {
    name: "Eve Elsewhere",
    clubName: "Bravo Speakers",
    email: "eve@example.test",
    officerRole: "Club President",
  });
  await createCompletion(elsewhere, course, new Date());

  let listAsked = false;
  testState.clubList = async () => {
    listAsked = true;
    return [];
  };
  return { round, president, secretary, treasurer, elsewhere, listAsked: () => listAsked };
}

describe("My club", () => {
  test("an officer sees their own club's roles with names and statuses", async () => {
    const { treasurer, listAsked } = await setUp();
    signIn(treasurer);

    const result = await loadMyClub(treasurer.id, { origin: "https://tli.example.test" });
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    const { view } = result;
    expect(view).toMatchObject({
      clubNumber: "1001",
      clubName: "Alpha Speakers",
      trainedCount: 1,
      needed: 3,
      meetsGoal: false,
      round: { name: "Current round" },
    });
    const byRole = Object.fromEntries(view.roles.map((role) => [role.role, role]));
    expect(byRole["Club President"]).toMatchObject({
      label: "Done",
      people: [{ name: "Pat P.", you: false }],
    });
    expect(byRole["Club Secretary"]).toMatchObject({
      label: "Started",
      people: [{ name: "Sam S.", you: false }],
    });
    expect(byRole["Club Treasurer"]).toMatchObject({
      label: "Not started",
      people: [{ name: "Tia T.", you: true }],
    });
    expect(byRole["Sergeant at Arms"]).toMatchObject({ label: "Nobody registered", people: [] });
    expect(view.whatsAppMessage).toContain("Hi Alpha Speakers officers!");
    expect(view.whatsAppMessage).toContain("https://tli.example.test");
    expect(listAsked()).toBe(false);
    expect(await loadCanViewClub(treasurer.id)).toBe(true);
  });

  test("shows no other club's data and no emails or member numbers", async () => {
    const { president } = await setUp();
    signIn(president);

    const result = await loadMyClub(president.id, { origin: "https://tli.example.test" });
    const text = JSON.stringify(result);
    expect(text).not.toContain("Eve");
    expect(text).not.toContain("Bravo");
    expect(text).not.toContain("1002");
    expect(text).not.toContain("@");
    expect(text).not.toContain("PN-");
  });

  test("the club comes from the profile now, not the session", async () => {
    const { treasurer } = await setUp();
    signIn(treasurer);
    await prisma.user.update({ where: { id: treasurer.id }, data: { clubNumber: "1002" } });

    const result = await loadMyClub(treasurer.id);
    expect(result.state).toBe("ok");
    if (result.state !== "ok") return;
    expect(result.view.clubNumber).toBe("1002");
    expect(JSON.stringify(result)).not.toContain("Pat");
  });

  test("someone without a club officer role gets the polite state", async () => {
    await setUp();
    const member = await createUser({
      name: "Mo Member",
      clubNumber: "1001",
      officerRole: "District Director",
    });
    signIn(member);
    expect(await loadMyClub(member.id)).toEqual({
      state: "not_officer",
      missing: ["officer_role"],
    });
    expect(await loadCanViewClub(member.id)).toBe(false);

    const noClub = await createUser({ name: "No Club", officerRole: "Club President" });
    expect(await loadMyClub(noClub.id)).toEqual({ state: "not_officer", missing: ["club"] });
  });

  test("with no round open, says so", async () => {
    const president = await createUser({
      name: "Pat President",
      clubNumber: "1001",
      clubName: "Alpha Speakers",
      officerRole: "Club President",
    });
    expect(await loadMyClub(president.id)).toEqual({
      state: "no_round",
      clubNumber: "1001",
      clubName: "Alpha Speakers",
    });
  });
});
