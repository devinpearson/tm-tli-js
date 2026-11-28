/**
 * The learner journey, on desktop and at phone size: register (club search, consent), confirm
 * the address with the emailed link, take a course (watch an MP4 lesson, read, fail and then
 * pass a quiz), attest, and check the certificate as a signed-out visitor at /verify/<code>.
 */
import { expect, test } from "@playwright/test";

import { CLUBS } from "./helpers/clubs";
import { createCourse, uniqueId, uniqueMemberNumber } from "./helpers/db";
import { magicLink, waitForEmail } from "./helpers/mail";

test("a new learner registers, completes a course and gets a certificate anyone can check", async ({
  page,
  browser,
}) => {
  // About 10 seconds of it is the video, which is credited in real time.
  test.setTimeout(120_000);
  const course = await createCourse();
  const id = uniqueId();
  const email = `learner-${id}@example.test`;
  const name = `Learner ${id}`;
  const club = CLUBS[0];

  await test.step("register", async () => {
    const since = new Date(Date.now() - 1000);
    await page.goto("/register");
    await page.getByLabel("Member number").fill(uniqueMemberNumber());
    await page.getByLabel("Full name").fill(name);
    await page.getByLabel("Email").fill(email);

    await page.getByRole("combobox", { name: "Club (optional)" }).fill("Durban");
    await page.getByRole("option", { name: new RegExp(club.clubName) }).click();
    await expect(page.getByText(`Club #${club.clubNumber}`)).toBeVisible();

    await page.getByText("Select role").click();
    await page.getByRole("option", { name: "Club President" }).click();

    // Consent is required: submitting without it explains why.
    await page.getByRole("button", { name: "Register and send magic link" }).click();
    await expect(page.getByText(/^To register, agree to the Terms of Use/)).toBeVisible();
    await page.getByRole("checkbox", { name: /I agree to the Terms of Use/ }).check();
    await page.getByRole("button", { name: "Register and send magic link" }).click();

    await expect(page).toHaveURL(/\/login\?verify=1&registered=1/);
    await expect(page.getByText("Confirm your email", { exact: true })).toBeVisible();
    // They can ask for the link again, and aren't offered to create the account they just did.
    await expect(page.getByRole("button", { name: "Send it again" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an account" })).toHaveCount(0);
    await expect(page.getByText(`We sent a link to ${email}.`)).toBeVisible();
    await expect(page.getByText(/Open it to confirm your address/)).toBeVisible();

    const confirmation = await waitForEmail(email, { since, subject: /^Confirm your/ });
    await page.goto(magicLink(confirmation));
    await expect(page).toHaveURL((url) => url.pathname === "/dashboard");
  });

  await test.step("open the course", async () => {
    await page.goto("/courses");
    const card = page.locator('[data-slot="card"]').filter({ hasText: course.title });
    await card.getByRole("link", { name: "View course" }).click();
    await expect(page.getByRole("heading", { name: course.title })).toBeVisible();
    await page.getByRole("link", { name: "Start course" }).click();
  });

  await test.step("watch the video lesson to completion", async () => {
    await expect(page.getByRole("heading", { name: "Welcome video" })).toBeVisible();
    await page.getByRole("button", { name: "Play Video" }).click();
    // The server credits watch time no faster than the clock: 90% of 10 seconds, then a save.
    await expect(page.getByText("Lesson complete. The lesson list and Up next")).toBeAttached({
      timeout: 30_000,
    });
    await page.getByRole("link", { name: "Club officer roles" }).last().click();
  });

  await test.step("mark the reading lesson read", async () => {
    await expect(page.getByRole("heading", { name: "Club officer roles" })).toBeVisible();
    await page.getByRole("button", { name: "Mark as read" }).click();
    await expect(page.getByText("You've read this lesson.")).toBeVisible();
    await page.getByRole("link", { name: "Check your knowledge" }).last().click();
  });

  await test.step("fail the quiz once, then pass it", async () => {
    await expect(page.getByRole("heading", { name: "Check your knowledge" })).toBeVisible();
    await page.getByRole("radio", { name: "The Treasurer" }).check();
    await page.getByRole("button", { name: "Submit answers" }).click();
    await expect(page.getByRole("heading", { name: "Not passed yet: 0%" })).toBeVisible();

    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("radio", { name: "The President" }).check();
    await page.getByRole("button", { name: "Submit answers" }).click();
    await expect(page.getByRole("heading", { name: "Passed: 100%" })).toBeVisible();
    // The quiz is the last lesson: it points at the attestation instead of leaving a dead end.
    await expect(page.getByText("One last step")).toBeVisible();
  });

  let certificatePath = "";
  await test.step("attest and see the course completed", async () => {
    await page.getByRole("link", { name: "Confirm and finish" }).click();
    await expect(page).toHaveURL(new RegExp(`/courses/${course.slug}#attestation$`));
    await page.getByRole("checkbox", { name: "I agree to the statement above." }).check();
    await page.getByRole("button", { name: "Complete course" }).click();
    // The form reloads the page, which then shows the completion (the badge beside the title).
    const completed = page
      .locator('[data-slot="badge"]')
      .getByText("Completed", { exact: true })
      .filter({ visible: true });
    await expect(completed).toBeVisible();
    // Visible only: right after a reload React may still hold a streamed copy in a hidden <div>.
    await expect(page.getByText(/^Completed on /).filter({ visible: true })).toBeVisible();

    await page.getByRole("link", { name: "View certificate" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/certificates\/TLI-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    await expect(page.getByText(name).first()).toBeVisible();
    certificatePath = new URL(page.url()).pathname;
  });

  await test.step("the certificate checks out for someone signed out", async () => {
    const code = certificatePath.split("/").at(-1);
    const visitor = await browser.newContext();
    const visitorPage = await visitor.newPage();
    await visitorPage.goto(`/verify/${code}`);
    await expect(visitorPage.getByText("Valid certificate")).toBeVisible();
    await expect(visitorPage.getByText(name)).toBeVisible();
    await expect(visitorPage.getByText(course.title)).toBeVisible();
    await visitor.close();
  });
});
