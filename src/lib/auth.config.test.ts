import { describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import type { Session } from "next-auth";

import { authConfig } from "./auth.config";

type Role = "LEARNER" | "ADMIN";

function authorize(path: string, role?: Role) {
  const auth = role
    ? ({ user: { id: "u1", role, memberNumber: "123" }, expires: "" } as Session)
    : null;
  const request = new NextRequest(new URL(path, "http://localhost:3000"));
  return authConfig.callbacks.authorized({ auth, request });
}

function redirectPath(result: unknown): string | null {
  if (!(result instanceof Response)) return null;
  const location = new URL(result.headers.get("location") ?? "");
  return location.pathname + location.search;
}

async function jsonError(result: unknown) {
  if (!(result instanceof Response)) return null;
  return {
    status: result.status,
    location: result.headers.get("location"),
    body: await result.json(),
  };
}

describe("authorized", () => {
  test("health, auth and registration APIs are open to everyone", () => {
    expect(authorize("/api/health")).toBe(true);
    expect(authorize("/api/auth/session")).toBe(true);
    expect(authorize("/api/register")).toBe(true);
    expect(authorize("/api/clubs?q=speakers")).toBe(true);
    expect(authorize("/verify/TLI-7K3M-Q9TB")).toBe(true);
    expect(authorize("/verify")).toBe(true);
    expect(authorize("/unsubscribe?token=abc")).toBe(true);
    expect(authorize("/api/cron/reminders")).toBe(true);
  });

  test("the root is the landing page when signed out and the dashboard when signed in", () => {
    // Signed out: the landing page itself.
    expect(authorize("/")).toBe(true);
    expect(authorize("/terms")).toBe(true);
    expect(authorize("/privacy")).toBe(true);
    expect(redirectPath(authorize("/", "LEARNER"))).toBe("/dashboard");
  });

  test("signed-out visitors are sent to login with a callback", () => {
    expect(redirectPath(authorize("/courses"))).toBe("/login?callbackUrl=%2Fcourses");
  });

  test("signed-out API requests get a 401 in JSON, not a redirect", async () => {
    for (const path of ["/api/progress", "/api/profile", "/api/attestation", "/api/admin/users"]) {
      expect(await jsonError(authorize(path))).toEqual({
        status: 401,
        location: null,
        body: { error: "Unauthorized" },
      });
    }
  });

  test("signed-in learners can call the API but not the admin API", async () => {
    expect(authorize("/api/progress", "LEARNER")).toBe(true);
    expect(await jsonError(authorize("/api/admin/users", "LEARNER"))).toEqual({
      status: 403,
      location: null,
      body: { error: "Forbidden" },
    });
  });

  test("admins can call the admin API", () => {
    expect(authorize("/api/admin/users", "ADMIN")).toBe(true);
    expect(authorize("/api/progress", "ADMIN")).toBe(true);
  });

  test("signed-in learners skip the login page and can't open admin", () => {
    expect(redirectPath(authorize("/login", "LEARNER"))).toBe("/dashboard");
    expect(redirectPath(authorize("/admin/courses", "LEARNER"))).toBe("/dashboard");
    expect(authorize("/courses", "LEARNER")).toBe(true);
  });

  test("the leader view and its API need a session, not admin (they check leader access)", async () => {
    expect(redirectPath(authorize("/leader"))).toBe("/login?callbackUrl=%2Fleader");
    expect((await jsonError(authorize("/api/leader/clubs/reminders")))?.status).toBe(401);
    expect(authorize("/leader", "LEARNER")).toBe(true);
    expect(authorize("/api/leader/clubs", "LEARNER")).toBe(true);
  });

  test("admins can open admin pages", () => {
    expect(authorize("/admin/courses", "ADMIN")).toBe(true);
  });
});
