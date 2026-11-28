import { describe, expect, test } from "bun:test";

import { POST as announce, GET as preview } from "@/app/api/admin/courses/[id]/announce/route";
import { AUDIT_ACTIONS } from "@/lib/audit";

import {
  createAdmin,
  createCourse,
  createUser,
  prisma,
  request,
  routeParams,
  signIn,
  testState,
} from "./helpers";

async function setUp(published = true) {
  const course = await createCourse({
    title: "Treasurer: Club Finances",
    targetRoles: ["Club Treasurer"],
    published,
  });
  const sipho = await createUser({ name: "Sipho Ndlovu", officerRole: "Club Treasurer" });
  const doubled = await createUser({
    name: "Dee Double",
    officerRole: "Club Secretary",
    additionalOfficerRoles: ["Club Treasurer"],
  });
  const started = await createUser({ name: "Sam Started", officerRole: "Club Treasurer" });
  await prisma.courseProgress.create({ data: { userId: started.id, courseId: course.id } });
  await createUser({ name: "Quiet Quinn", officerRole: "Club Treasurer", emailReminders: false });
  await createUser({ name: "Pat President", officerRole: "Club President" });
  return { course, sipho, doubled };
}

type Handler = (
  request: Request,
  context: { params: Promise<{ id: string }> },
) => Promise<Response>;

const call = (handler: Handler, id: string, method = "POST") =>
  handler(request(`/api/admin/courses/${id}/announce`, { method }), routeParams({ id }));

describe("announcing a course (9.6)", () => {
  test("emails the Treasurers who haven't opened it, once, and audits it", async () => {
    const { course, sipho, doubled } = await setUp();
    signIn(await createAdmin({ name: "Lerato Mahlangu" }));

    const shown = await (await call(preview, course.id, "GET")).json();
    expect(shown.recipients).toBe(2);
    expect(shown.message.subject).toBe("New on TLI Training: Treasurer: Club Finances");
    expect(testState.sentEmails).toHaveLength(0);

    const sent = await call(announce, course.id);
    expect(sent.status).toBe(200);
    expect(await sent.json()).toMatchObject({ sent: 2, failed: 0, alreadyStarted: 1, optedOut: 1 });
    expect(testState.sentEmails.map((email) => email.to).sort()).toEqual(
      [sipho.email, doubled.email].sort(),
    );
    expect(testState.sentEmails[0].headers?.["List-Unsubscribe"]).toBeString();

    const stored = await prisma.course.findUniqueOrThrow({ where: { id: course.id } });
    expect(stored.announcedByName).toBe("Lerato Mahlangu");
    expect(stored.announcedAt).toBeInstanceOf(Date);
    const [entry] = await prisma.auditLog.findMany({
      where: { action: AUDIT_ACTIONS.courseAnnounce },
    });
    expect(entry.summary).toBe(
      'Announced "Treasurer: Club Finances" to 2 learners. 1 skipped (already started), 1 skipped (reminders off).',
    );

    const again = await call(announce, course.id);
    expect(again.status).toBe(409);
    expect(testState.sentEmails).toHaveLength(2);
  });

  test("a draft can't be announced; learners can't announce", async () => {
    const { course } = await setUp(false);
    signIn(await createAdmin());
    expect((await call(announce, course.id)).status).toBe(409);
    signIn(await createUser());
    expect((await call(announce, course.id)).status).toBe(403);
    expect(testState.sentEmails).toHaveLength(0);
  });
});
