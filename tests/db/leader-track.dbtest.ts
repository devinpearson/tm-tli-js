import { describe, expect, test } from "bun:test";

import { GET as leadersRoute } from "@/app/api/admin/leaders/route";
import { loadLeaderTrack } from "@/lib/leader-track";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  prisma,
  request,
  signIn,
} from "./helpers";

/**
 * Ann (Area Director, trained), Ben (Area Director, only finished a course for everyone), Cat
 * (Club President who is also Division Director, started her course), Dan (Area scope only,
 * trained) and Zed (Club Treasurer, not a leader). One course each for Area and Division
 * Directors, one unpublished, and one for everyone.
 */
async function setUp() {
  const area = await createCourse({
    title: "Area Director training",
    targetRoles: ["Area Director"],
  });
  const division = await createCourse({
    title: "Division Director training",
    targetRoles: ["Division Director"],
  });
  await createCourse({
    title: "Draft for Area Directors",
    targetRoles: ["Area Director"],
    published: false,
  });
  const everyone = await createCourse({ title: "Welcome" });

  const ann = await createUser({ name: "Ann", officerRole: "Area Director", district: "74" });
  await createCompletion(ann, area, new Date());
  const ben = await createUser({ name: "Ben", officerRole: "Area Director", district: "74" });
  await createCompletion(ben, everyone, new Date());
  const cat = await createUser({
    name: "Cat",
    officerRole: "Club President",
    additionalOfficerRoles: ["Division Director"],
  });
  await prisma.courseProgress.create({
    data: { userId: cat.id, courseId: division.id, status: "IN_PROGRESS" },
  });
  const dan = await createUser({ name: "Dan", email: "dan@example.test" });
  await prisma.leaderScope.create({
    data: { userId: dan.id, level: "AREA", district: "74", division: "D", area: "01" },
  });
  await createCompletion(dan, area, new Date());
  await createUser({ name: "Zed", officerRole: "Club Treasurer" });
  return { ann, ben, cat, dan };
}

describe("district-leader track", () => {
  test("rolls up leaders by role against the 85% target", async () => {
    await setUp();
    const { rows, summary } = await loadLeaderTrack();

    expect(rows.map((row) => [row.name, row.status])).toEqual([
      ["Ben", "not_started"],
      ["Cat", "in_progress"],
      ["Ann", "trained"],
      ["Dan", "trained"],
    ]);
    expect(rows.find((row) => row.name === "Dan")?.scopeLabels).toEqual([
      "Area D01 Director, District 74",
    ]);
    expect(summary).toMatchObject({
      counted: 4,
      trained: 2,
      percent: 50,
      target: 85,
      meetsTarget: false,
      needed: 2,
    });
    expect(summary.byRole).toEqual([
      { role: "Area Director", leaders: 3, trained: 2, percent: 66, courses: 1 },
      { role: "Division Director", leaders: 1, trained: 0, percent: 0, courses: 1 },
    ]);
  });

  test("the CSV is for admins only", async () => {
    await setUp();
    const learner = await createUser();
    signIn(learner);
    expect((await leadersRoute(request("/api/admin/leaders?format=csv"))).status).toBe(403);

    signIn(await createAdmin());
    const response = await leadersRoute(request("/api/admin/leaders?format=csv"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/csv");
    const text = await response.text();
    expect(text).toContain('"Cat"');
    expect(text).toContain('"Division Director: In progress"');
    expect(text).not.toContain("Zed");
    expect(text).not.toContain("Draft for Area Directors");
  });
});
