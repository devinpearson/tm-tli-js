import { afterEach, describe, expect, test } from "bun:test";

import { GET as getReport } from "@/app/api/admin/reports/route";
import { REPORT_CSV_HEADERS } from "@/lib/reports";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  prisma,
  request,
  signIn,
} from "./helpers";

afterEach(() => {
  process.env.TLI_TIME_ZONE = "UTC";
});

/**
 * Pieter finished in Round 1 as Club Secretary and is VP Education now; Late finished on Round 1's
 * last evening (UTC), which is the next morning in Johannesburg; Ida is still going.
 */
async function setUp() {
  const [round1, round2] = await Promise.all([
    prisma.trainingRound.create({
      data: { name: "Round 1", startsOn: new Date("2026-06-01"), endsOn: new Date("2026-08-31") },
    }),
    prisma.trainingRound.create({
      data: { name: "Round 2", startsOn: new Date("2026-12-01"), endsOn: new Date("2027-02-28") },
    }),
  ]);
  const course = await createCourse({ title: "Club Officer Training", officerTraining: true });
  const pieter = await createUser({
    name: "Pieter Mostert",
    clubNumber: "5555",
    clubName: "Pinelands Club",
    officerRole: "Club Secretary",
  });
  await createCompletion(pieter, course, new Date("2026-07-10T08:00:00Z"));
  await prisma.user.update({
    where: { id: pieter.id },
    data: { officerRole: "Vice President Education", clubNumber: "6666", clubName: "New Club" },
  });
  const late = await createUser({ name: "Late Finisher", officerRole: "Club Treasurer" });
  await createCompletion(late, course, new Date("2026-08-31T22:30:00Z"));
  const ida = await createUser({ name: "Ida Inprogress", officerRole: "Club President" });
  await prisma.courseProgress.create({
    data: { userId: ida.id, courseId: course.id, status: "IN_PROGRESS" },
  });
  signIn(await createAdmin());
  return { round1, round2 };
}

async function report(query = "") {
  const response = await getReport(request(`/api/admin/reports${query}`));
  expect(response.status).toBe(200);
  return response.json();
}

type Row = { name: string; officerRole: string; clubNumber: string; completedRound: string | null };

describe("progress report by round (8.7)", () => {
  test("completed rows show the club and role of the completion, others the profile", async () => {
    await setUp();
    const data = await report();
    const byName = new Map<string, Row>(data.rows.map((row: Row) => [row.name, row]));
    expect(byName.get("Pieter Mostert")).toMatchObject({
      officerRole: "Club Secretary",
      clubNumber: "5555",
      fromCompletion: true,
      completedRound: "Round 1",
    });
    expect(byName.get("Ida Inprogress")).toMatchObject({
      officerRole: "Club President",
      fromCompletion: false,
      completedAt: null,
    });
  });

  test("the round filter keeps completions in the round, by the district's time zone", async () => {
    const { round1, round2 } = await setUp();
    const utc = await report(`?roundId=${round1.id}`);
    expect(utc.rows.map((row: Row) => row.name)).toEqual(["Late Finisher", "Pieter Mostert"]);
    expect(utc.pagination.total).toBe(2);

    process.env.TLI_TIME_ZONE = "Africa/Johannesburg";
    const local = await report(`?roundId=${round1.id}`);
    expect(local.rows.map((row: Row) => row.name)).toEqual(["Pieter Mostert"]);
    expect(local.pagination.total).toBe(1);

    expect((await report(`?roundId=${round2.id}`)).rows).toEqual([]);
    expect((await report("?roundId=nope")).pagination.total).toBe(0);
  });

  test("the CSV names each completion's round", async () => {
    const { round1 } = await setUp();
    const response = await getReport(request(`/api/admin/reports?roundId=${round1.id}&format=csv`));
    const lines = (await response.text()).replaceAll('"', "").trim().split(/\r?\n/);
    const header = lines[0].split(",");
    expect(header).toEqual([...REPORT_CSV_HEADERS]);
    const pieter = lines.find((line) => line.startsWith("Pieter Mostert")) ?? "";
    expect(pieter).toContain("Club Secretary");
    expect(pieter.split(",")[REPORT_CSV_HEADERS.indexOf("Round")]).toBe("Round 1");
  });
});
