import { describe, expect, test } from "bun:test";
import { GET as adminExport } from "@/app/api/admin/users/[id]/export/route";
import { DELETE as adminDelete } from "@/app/api/admin/users/[id]/route";
import { AUDIT_ACTIONS } from "@/lib/audit";

import {
  createAdmin,
  createCompletion,
  createCourse,
  createUser,
  jsonRequest,
  prisma,
  request,
  routeParams,
  signIn,
} from "./helpers";

async function member() {
  const user = await createUser({ name: "Pieter Mostert", email: "pieter@example.test" });
  const course = await createCourse({ title: "Officer Basics" });
  await createCompletion(user, course, new Date("2026-07-10T08:00:00Z"));
  return user;
}

function remove(id: string, confirmEmail?: string) {
  return adminDelete(
    jsonRequest(
      `/api/admin/users/${id}`,
      confirmEmail === undefined ? {} : { confirmEmail },
      "DELETE",
    ),
    routeParams({ id }),
  );
}

describe("admin data requests (8.6)", () => {
  test("an admin downloads a member's data; the download is audited", async () => {
    const pieter = await member();
    signIn(await createAdmin({ name: "Karin Admin" }));

    const response = await adminExport(
      request(`/api/admin/users/${pieter.id}/export`),
      routeParams({ id: pieter.id }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain(
      `tli-training-data-${pieter.memberNumber}-`,
    );
    const body = await response.json();
    expect(body.profile).toMatchObject({ id: pieter.id, name: "Pieter Mostert" });
    expect(body.completions).toHaveLength(1);

    const [entry] = await prisma.auditLog.findMany({
      where: { action: AUDIT_ACTIONS.accountExport },
    });
    expect(entry).toMatchObject({ targetUserId: pieter.id });
    expect(entry.actorName).toContain("Karin Admin");
    expect(entry.summary).toContain("Pieter Mostert");

    expect(
      (await adminExport(request("/api/admin/users/nope/export"), routeParams({ id: "nope" })))
        .status,
    ).toBe(404);
  });

  test("learners can't use either", async () => {
    const pieter = await member();
    signIn(await createUser());
    expect(
      (
        await adminExport(
          request(`/api/admin/users/${pieter.id}/export`),
          routeParams({ id: pieter.id }),
        )
      ).status,
    ).toBe(403);
    expect((await remove(pieter.id, pieter.email)).status).toBe(403);
    expect(await prisma.user.count({ where: { id: pieter.id } })).toBe(1);
  });

  test("deleting needs the member's email typed, and is audited in the admin's name", async () => {
    const pieter = await member();
    const admin = await createAdmin({ name: "Karin Admin" });
    signIn(admin);

    const wrong = await remove(pieter.id, "someone@example.test");
    expect(wrong.status).toBe(400);
    expect((await remove(pieter.id)).status).toBe(400);
    expect(await prisma.user.count({ where: { id: pieter.id } })).toBe(1);

    const done = await remove(pieter.id, "  PIETER@example.test ");
    expect(done.status).toBe(200);
    expect(await prisma.user.count({ where: { id: pieter.id } })).toBe(0);
    expect(await prisma.courseCompletion.count()).toBe(0);

    const [entry] = await prisma.auditLog.findMany({
      where: { action: AUDIT_ACTIONS.accountDelete },
    });
    expect(entry).toMatchObject({ actorId: admin.id, targetUserId: pieter.id });
    expect(entry.summary).toContain("at their request. 1 certificate deleted with it.");

    expect((await remove(pieter.id, pieter.email)).status).toBe(404);
  });

  test("an admin can't delete their own account here", async () => {
    const admin = await createAdmin();
    await createAdmin();
    signIn(admin);
    const response = await remove(admin.id, admin.email);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Delete your own account from your profile.");
    expect(await prisma.user.count({ where: { id: admin.id } })).toBe(1);
  });
});
