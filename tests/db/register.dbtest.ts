import { describe, expect, test } from "bun:test";

import { POST } from "@/app/api/register/route";
import { ClubLookupUnavailableError } from "@/lib/clubs";
import { PENDING_REGISTRATION_CLEANUP_MS } from "@/lib/registration";

import { createUser, jsonRequest, prisma, testState } from "./helpers";

const details = {
  memberNumber: " PN-555 ",
  email: "New.Person@Example.test",
  name: " New Person ",
  officerRole: "VP Education",
  termLabel: "2026-2027",
};

async function register(body: Record<string, unknown>) {
  const response = await POST(jsonRequest("/api/register", body));
  return { status: response.status, body: await response.json() };
}

describe("POST /api/register", () => {
  test("stores a pending registration, not a user", async () => {
    const result = await register(details);

    expect(result.status).toBe(200);
    expect(result.body.success).toBe(true);
    expect(await prisma.user.count()).toBe(0);
    const pending = await prisma.pendingRegistration.findUniqueOrThrow({
      where: { email: "new.person@example.test" },
    });
    expect(pending).toMatchObject({
      memberNumber: "PN-555",
      name: "New Person",
      officerRole: "VP Education",
      termLabel: "2026-2027",
      clubNumber: null,
    });
  });

  test("gives the same answer for a new address, a registered one and a taken member number", async () => {
    await createUser({ email: "existing@example.test", memberNumber: "PN-777" });

    const fresh = await register(details);
    const existing = await register({ ...details, email: "existing@example.test" });
    const takenNumber = await register({
      ...details,
      email: "someone.else@example.test",
      memberNumber: "PN-777",
    });

    expect(existing).toEqual(fresh);
    expect(takenNumber).toEqual(fresh);
    // A registered address gets no pending row (the email will offer a sign-in link instead).
    expect(
      await prisma.pendingRegistration.findUnique({ where: { email: "existing@example.test" } }),
    ).toBeNull();
    // A taken member number is stored and explained in the email, not refused here.
    expect(
      await prisma.pendingRegistration.findUnique({
        where: { email: "someone.else@example.test" },
      }),
    ).not.toBeNull();
  });

  test("registering again replaces the details", async () => {
    await register(details);
    await register({ ...details, name: "Changed Name", officerRole: "" });

    const rows = await prisma.pendingRegistration.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Changed Name", officerRole: null });
  });

  test("clears out stale pending registrations", async () => {
    await prisma.pendingRegistration.create({
      data: {
        email: "stale@example.test",
        memberNumber: "PN-1",
        name: "Stale",
        updatedAt: new Date(Date.now() - PENDING_REGISTRATION_CLEANUP_MS - 60_000),
      },
    });

    await register(details);

    const emails = (await prisma.pendingRegistration.findMany()).map((row) => row.email);
    expect(emails).toEqual(["new.person@example.test"]);
  });

  test("takes the club's details from the reports API", async () => {
    const asked: string[] = [];
    testState.clubLookup = async (clubNumber) => {
      asked.push(clubNumber);
      return {
        clubNumber: "9682",
        clubName: "Speakers Corner",
        district: "74",
        division: "B",
        area: "B3",
        status: "Active",
      };
    };

    const result = await register({ ...details, clubNumber: "00009682", district: "99" });

    expect(result.status).toBe(200);
    expect(asked).toEqual(["9682"]);
    const pending = await prisma.pendingRegistration.findFirstOrThrow();
    expect(pending).toMatchObject({
      clubNumber: "9682",
      clubName: "Speakers Corner",
      district: "74",
      division: "B",
      area: "B3",
    });
  });

  test("refuses a club the reports API doesn't know", async () => {
    testState.clubLookup = async () => null;

    const result = await register({ ...details, clubNumber: "123" });

    expect(result.status).toBe(400);
    expect(result.body.error).toContain("no Toastmasters club number 123");
    expect(await prisma.pendingRegistration.count()).toBe(0);
  });

  test("keeps the club number as typed when the reports API is down", async () => {
    testState.clubLookup = async () => {
      throw new ClubLookupUnavailableError("down");
    };

    const result = await register({ ...details, clubNumber: "0042", district: " 74 " });

    expect(result.status).toBe(200);
    const pending = await prisma.pendingRegistration.findFirstOrThrow();
    expect(pending).toMatchObject({
      clubNumber: "42",
      clubName: null,
      district: "74",
      division: null,
      area: null,
    });
  });

  test("rejects invalid input", async () => {
    const result = await register({ ...details, email: "not-an-email" });

    expect(result.status).toBe(400);
    expect(result.body.error).toBe("Valid email is required");
    expect(await prisma.pendingRegistration.count()).toBe(0);
  });
});
