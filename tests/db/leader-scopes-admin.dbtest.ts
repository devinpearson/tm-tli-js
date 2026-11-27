import { describe, expect, test } from "bun:test";

import { DELETE as revoke } from "@/app/api/admin/users/[id]/leader-scopes/[scopeId]/route";
import { POST as grant } from "@/app/api/admin/users/[id]/leader-scopes/route";
import { AUDIT_ACTIONS } from "@/lib/audit";
import { loadLeaderScopes } from "@/lib/leader-scopes";

import {
  createAdmin,
  createUser,
  jsonRequest,
  prisma,
  request,
  routeParams,
  signIn,
} from "./helpers";

async function grantScope(userId: string, body: unknown) {
  const response = await grant(
    jsonRequest(`/api/admin/users/${userId}/leader-scopes`, body),
    routeParams({ id: userId }),
  );
  return { status: response.status, body: await response.json() };
}

async function revokeScope(userId: string, scopeId: string) {
  const response = await revoke(
    request(`/api/admin/users/${userId}/leader-scopes/${scopeId}`, { method: "DELETE" }),
    routeParams({ id: userId, scopeId }),
  );
  return { status: response.status, body: await response.json() };
}

describe("admin leader access", () => {
  test("an admin grants a normalised scope, audited, and can't grant it twice", async () => {
    const admin = await createAdmin({ name: "Ann Admin" });
    const person = await createUser({ name: "Sipho Area", email: "sipho@example.test" });
    signIn(admin);

    const { status, body } = await grantScope(person.id, {
      level: "AREA",
      district: "074",
      division: "d",
      area: "1",
    });
    expect(status).toBe(201);
    expect(body).toMatchObject({ level: "AREA", district: "74", division: "D", area: "01" });

    const stored = await prisma.leaderScope.findFirstOrThrow();
    expect(stored).toMatchObject({ userId: person.id, createdById: admin.id });

    const audit = await prisma.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: AUDIT_ACTIONS.leaderScopeGrant,
      actorId: admin.id,
      targetUserId: person.id,
    });
    expect(audit[0].summary).toBe(
      "Gave Sipho Area <sipho@example.test> leader access as Area D01 Director, District 74.",
    );

    const twice = await grantScope(person.id, {
      level: "AREA",
      district: "74",
      division: "D",
      area: "D01",
    });
    expect(twice.status).toBe(409);
    expect(await prisma.leaderScope.count()).toBe(1);
  });

  test("refuses incomplete scopes and unknown people", async () => {
    signIn(await createAdmin());
    const person = await createUser();
    expect(
      (await grantScope(person.id, { level: "AREA", district: "74", division: "D" })).status,
    ).toBe(400);
    expect((await grantScope(person.id, { level: "DIVISION", district: "74" })).status).toBe(400);
    expect((await grantScope(person.id, { level: "CLUB", district: "74" })).status).toBe(400);
    expect((await grantScope(person.id, null)).status).toBe(400);
    expect((await grantScope("missing", { level: "DISTRICT", district: "74" })).status).toBe(404);
    expect(await prisma.leaderScope.count()).toBe(0);
    expect(await prisma.auditLog.count()).toBe(0);
  });

  test("an admin removes a scope, audited; it's gone on the next read", async () => {
    const admin = await createAdmin();
    const person = await createUser({ name: "Dee Division" });
    signIn(admin);
    const { body: scope } = await grantScope(person.id, {
      level: "DIVISION",
      district: "74",
      division: "D",
    });
    expect(await loadLeaderScopes(person.id)).toHaveLength(1);

    // The scope id has to belong to the person in the URL.
    const other = await createUser();
    expect((await revokeScope(other.id, scope.id)).status).toBe(404);

    expect((await revokeScope(person.id, scope.id)).status).toBe(200);
    expect(await loadLeaderScopes(person.id)).toEqual([]);
    const audit = await prisma.auditLog.findMany({ orderBy: { createdAt: "asc" } });
    expect(audit.map((entry) => entry.action)).toEqual([
      AUDIT_ACTIONS.leaderScopeGrant,
      AUDIT_ACTIONS.leaderScopeRevoke,
    ]);
    expect(audit[1].summary).toContain("leader access as Division D Director, District 74");

    expect((await revokeScope(person.id, scope.id)).status).toBe(404);
  });

  test("a non-admin can't grant or remove leader access, even with a scope", async () => {
    const person = await createUser();
    const scope = await prisma.leaderScope.create({
      data: { userId: person.id, level: "AREA", district: "74", division: "D", area: "01" },
    });
    signIn(person);
    expect((await grantScope(person.id, { level: "DISTRICT", district: "74" })).status).toBe(403);
    expect((await revokeScope(person.id, scope.id)).status).toBe(403);
    // A stale ADMIN role in the session isn't enough either: the database says learner.
    signIn(person, "ADMIN");
    expect((await grantScope(person.id, { level: "DISTRICT", district: "74" })).status).toBe(403);
    expect(await prisma.leaderScope.count()).toBe(1);
    expect(await prisma.auditLog.count()).toBe(0);
  });
});
