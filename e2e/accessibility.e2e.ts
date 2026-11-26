/**
 * axe-core checks (WCAG 2.1 A and AA rules) on the main pages, signed out and as a learner and
 * an admin. Lighthouse (scripts/lighthouse.sh) covers the public pages of a production image;
 * these reach the signed-in ones too.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { signInWithMagicLink } from "./helpers/auth";
import { createCourse, createUser, ensureAdmin, prisma } from "./helpers/db";
import { ADMIN_EMAIL } from "./helpers/env";

/**
 * Violations already in the app when these checks were added, by page and axe rule. They are
 * left out (and listed as annotations in the report) so that the check catches new ones; remove
 * an entry once its page is fixed.
 */
// Fixed so far: the officer-role select's name, muted-text and destructive contrast. Add an entry
// here (with a note) only for a violation that can't be fixed yet.
const KNOWN_VIOLATIONS: { path: RegExp; rule: string; note: string }[] = [];

async function expectNoViolations(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const violations = results.violations.filter((violation) => {
    const known = KNOWN_VIOLATIONS.find(
      (entry) => entry.rule === violation.id && entry.path.test(path),
    );
    if (known) {
      test
        .info()
        .annotations.push({ type: "known a11y issue", description: `${path}: ${known.note}` });
    }
    return !known;
  });
  const summary = violations.map(
    (violation) =>
      `${violation.id} (${violation.impact}): ${violation.help}\n` +
      violation.nodes
        .map((node) => `    ${node.target.join(" ")}: ${node.any[0]?.message ?? ""}`)
        .join("\n"),
  );
  expect.soft(summary, `axe violations on ${path}`).toEqual([]);
}

test("public pages", async ({ page }) => {
  for (const path of ["/", "/login", "/register", "/verify", "/terms", "/privacy"]) {
    await test.step(path, () => expectNoViolations(page, path));
  }
});

test("learner pages", async ({ page }) => {
  const course = await createCourse();
  const lessons = await prisma.lesson.findMany({
    where: { module: { courseId: course.id } },
    orderBy: { sortOrder: "asc" },
  });
  const learner = await createUser();
  await signInWithMagicLink(page, learner.email);
  const paths = [
    "/dashboard",
    "/courses",
    `/courses/${course.slug}`,
    ...lessons.map((lesson) => `/courses/${course.slug}/lessons/${lesson.id}`),
    "/certificates",
    "/profile",
  ];
  for (const path of paths) {
    await test.step(path, () => expectNoViolations(page, path));
  }
});

test("admin pages", async ({ page }) => {
  const course = await createCourse({ published: false });
  await ensureAdmin(ADMIN_EMAIL);
  await signInWithMagicLink(page, ADMIN_EMAIL);
  for (const path of [
    "/admin",
    "/admin/courses",
    `/admin/courses/${course.id}`,
    "/admin/users",
    "/admin/reports",
  ]) {
    await test.step(path, () => expectNoViolations(page, path));
  }
});
