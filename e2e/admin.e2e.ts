/**
 * The admin journey: sign in as an ADMIN_EMAILS address, build a course in the editor (a module,
 * an MP4 lesson by URL, a reading and a quiz), publish it, and find a learner's completion of it
 * in Reports.
 */
import { expect, test } from "@playwright/test";

import { signInWithMagicLink } from "./helpers/auth";
import {
  createUser,
  ensureAdmin,
  prisma,
  recordCompletion,
  uniqueId,
  VIDEO_URL,
} from "./helpers/db";
import { ADMIN_EMAIL } from "./helpers/env";

test("an admin builds and publishes a course, then sees a completion in Reports", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const title = `Officer Basics ${uniqueId()}`;

  await ensureAdmin(ADMIN_EMAIL);
  await signInWithMagicLink(page, ADMIN_EMAIL);

  await test.step("create the course", async () => {
    await page.goto("/admin/courses");
    await page.getByLabel("Course title").fill(title);
    await page.getByRole("button", { name: "Create course" }).click();
    await expect(page).toHaveURL(/\/admin\/courses\/[a-z0-9]+$/);
    await expect(page.getByRole("heading", { name: "1. Course settings" })).toBeVisible();
  });
  const courseId = new URL(page.url()).pathname.split("/").at(-1) as string;

  await test.step("add a module", async () => {
    const addModule = page.getByRole("heading", { name: "Add module" }).locator("..");
    await addModule.getByRole("textbox", { name: "Module title" }).fill("Your first month");
    await addModule.getByRole("button", { name: "Add module" }).click();
    await expect(page.getByText("Module 1 · 0 lessons")).toBeVisible();
  });

  const addLesson = page.getByRole("heading", { name: "Add lesson" }).locator("..");

  await test.step("add an MP4 video lesson by URL", async () => {
    await addLesson
      .getByRole("textbox", { name: "Lesson title" })
      .fill("Welcome from the district");
    await addLesson.getByRole("combobox", { name: "Video source" }).selectOption({
      label: "Video file (MP4)",
    });
    const videoUrl = addLesson.getByRole("textbox", { name: "Video URL" });
    await videoUrl.fill(VIDEO_URL);
    await videoUrl.blur();
    // The duration is read from the file's metadata.
    await expect(addLesson.getByText("Detected from the video.")).toBeVisible();
    await expect(addLesson.getByLabel("Duration (m:ss)")).toHaveValue("0:10");
    await addLesson.getByRole("button", { name: "Add lesson" }).click();
    await expect(page.getByText("Module 1 · 1 lesson", { exact: true })).toBeVisible();
  });

  await test.step("add a reading lesson", async () => {
    await addLesson.getByRole("textbox", { name: "Lesson title" }).fill("Your duties");
    await addLesson.getByRole("combobox", { name: "Lesson type" }).selectOption({
      label: "Reading (text)",
    });
    await addLesson
      .getByLabel("Reading text")
      .fill("Read the club constitution and agree on the term's goals.");
    await addLesson.getByRole("button", { name: "Add lesson" }).click();
    await expect(page.getByText("Module 1 · 2 lessons")).toBeVisible();
  });

  await test.step("add a quiz with a question", async () => {
    await addLesson.getByRole("textbox", { name: "Lesson title" }).fill("Quick check");
    await addLesson.getByRole("combobox", { name: "Lesson type" }).selectOption({ label: "Quiz" });
    await addLesson.getByRole("button", { name: "Add lesson" }).click();
    await expect(page.getByText("Module 1 · 3 lessons")).toBeVisible();

    // The new quiz starts with a placeholder question to edit; each field saves when left.
    const question = page.getByText("Question 1", { exact: true }).locator("../..");
    await question.getByLabel("Question 1: the question").fill("How often does the club meet?");
    await question.getByLabel("Question 1, option 1").fill("Never");
    await question.getByLabel("Question 1, option 2").fill("Every week");
    await question.getByRole("radio", { name: "Option 2 is correct" }).check();
    await question.getByLabel("Question 1: the question").click();
    await question.getByLabel("Question 1, option 1").click();
    await expect(question.getByRole("status")).toHaveText("Saved");
  });

  await test.step("publish it", async () => {
    await page.getByRole("checkbox", { name: "Published" }).check();
    const settings = page.getByRole("region", { name: "1. Course settings" });
    await expect(settings.getByRole("status").first()).toHaveText("Saved");
    await page.reload();
    await expect(page.getByRole("checkbox", { name: "Published" })).toBeChecked();

    const saved = await prisma.course.findUniqueOrThrow({
      where: { id: courseId },
      include: {
        modules: {
          include: { lessons: { include: { questions: { include: { options: true } } } } },
        },
      },
    });
    expect(saved.published).toBe(true);
    const lessons = saved.modules[0].lessons.sort((a, b) => a.sortOrder - b.sortOrder);
    expect(lessons.map((lesson) => [lesson.type, lesson.title])).toEqual([
      ["VIDEO", "Welcome from the district"],
      ["READING", "Your duties"],
      ["QUIZ", "Quick check"],
    ]);
    expect(lessons[0]).toMatchObject({
      mediaType: "LOCAL",
      videoUrl: VIDEO_URL,
      durationSeconds: 10,
    });
    expect(lessons[2].questions[0].prompt).toBe("How often does the club meet?");
    expect(
      lessons[2].questions[0].options
        .filter((option) => option.correct)
        .map((option) => option.text),
    ).toEqual(["Every week"]);
  });

  await test.step("a learner's completion shows in Reports", async () => {
    // The learner journey (learner.e2e.ts) earns a completion through the screens; here one is
    // recorded directly, as the attestation would.
    const learner = await createUser();
    await recordCompletion(learner.id, courseId);

    await page.goto("/admin/reports");
    // exact: other tests' rows have reset buttons named "Reset …'s progress in E2E Course …".
    await page.getByLabel("Course", { exact: true }).selectOption({ label: title });
    await page.getByRole("button", { name: "Apply filters" }).click();
    const row = page.getByRole("row").filter({ hasText: learner.name });
    await expect(row).toContainText(title);
    await expect(row).toContainText("Completed");
    await expect(row).toContainText("100%");
  });
});
