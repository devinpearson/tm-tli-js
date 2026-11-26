/**
 * Who can see what: the landing page and the sign-in redirect for visitors, admin pages closed
 * to learners, and drafts invisible to them.
 */
import { expect, test } from "@playwright/test";

import { signInWithMagicLink } from "./helpers/auth";
import { createCourse, createUser, prisma } from "./helpers/db";

test("a signed-out visitor sees the landing page and is sent to sign in from the dashboard", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Register" }).first()).toBeVisible();

  await page.goto("/dashboard");
  await expect(page).toHaveURL((url) => url.pathname === "/login");
  expect(new URL(page.url()).searchParams.get("callbackUrl")).toBe("/dashboard");
  await expect(page.getByRole("button", { name: "Send magic link" })).toBeVisible();

  // The API answers in JSON rather than redirecting.
  const response = await page.request.get("/api/admin/reports");
  expect(response.status()).toBe(401);
});

test.describe("a signed-in learner", () => {
  test("can't open admin pages or admin APIs", async ({ page }) => {
    const learner = await createUser();
    await signInWithMagicLink(page, learner.email);

    await page.goto("/admin");
    await expect(page).toHaveURL((url) => url.pathname === "/dashboard");
    await page.goto("/admin/reports");
    await expect(page).toHaveURL((url) => url.pathname === "/dashboard");

    const response = await page.request.get("/api/admin/reports");
    expect(response.status()).toBe(403);
  });

  test("gets not found for an unpublished course and its lessons", async ({ page }) => {
    const draft = await createCourse({ published: false });
    const lesson = await prisma.lesson.findFirstOrThrow({
      where: { module: { courseId: draft.id } },
    });
    const learner = await createUser();
    await signInWithMagicLink(page, learner.email);

    // Not asserting the HTTP status: (app)/loading.tsx makes the page stream, so Next.js has
    // already sent 200 by the time notFound() runs (it adds a noindex tag instead).
    await page.goto(`/courses/${draft.slug}`);
    await expect(page.getByRole("heading", { name: "We couldn't find that page" })).toBeVisible();
    await expect(page.getByText(draft.title)).toHaveCount(0);

    await page.goto(`/courses/${draft.slug}/lessons/${lesson.id}`);
    await expect(page.getByRole("heading", { name: "We couldn't find that page" })).toBeVisible();
    await expect(page.getByText(lesson.title)).toHaveCount(0);

    await page.goto("/courses");
    await expect(page.getByRole("heading", { name: "Courses" }).first()).toBeVisible();
    await expect(page.getByText(draft.title)).toHaveCount(0);
  });
});
