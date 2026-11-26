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

describe("authorized", () => {
  test("health, auth and registration APIs are open to everyone", () => {
    expect(authorize("/api/health")).toBe(true);
    expect(authorize("/api/auth/session")).toBe(true);
    expect(authorize("/api/register")).toBe(true);
  });

  test("the root redirects to the dashboard or to login", () => {
    expect(redirectPath(authorize("/"))).toBe("/login");
    expect(redirectPath(authorize("/", "LEARNER"))).toBe("/dashboard");
  });

  test("signed-out visitors are sent to login with a callback", () => {
    expect(redirectPath(authorize("/courses"))).toBe("/login?callbackUrl=%2Fcourses");
    expect(redirectPath(authorize("/api/progress"))).toBe("/login?callbackUrl=%2Fapi%2Fprogress");
  });

  test("signed-in learners skip the login page and can't open admin", () => {
    expect(redirectPath(authorize("/login", "LEARNER"))).toBe("/dashboard");
    expect(redirectPath(authorize("/admin/courses", "LEARNER"))).toBe("/dashboard");
    expect(authorize("/courses", "LEARNER")).toBe(true);
  });

  test("admins can open admin pages", () => {
    expect(authorize("/admin/courses", "ADMIN")).toBe(true);
  });
});
