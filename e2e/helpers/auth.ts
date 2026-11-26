import { expect, type Page } from "@playwright/test";

import { magicLink, waitForEmail } from "./mail";

/**
 * Signs in as an existing account the way a person does: asks for a magic link on /login, reads
 * it from the outbox and opens it. Ends on the dashboard (or `callbackUrl`).
 */
export async function signInWithMagicLink(page: Page, email: string) {
  // The outbox records times in whole milliseconds; a little slack for clock rounding.
  const since = new Date(Date.now() - 1000);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send magic link" }).click();
  await expect(page.getByText("Check your email", { exact: true })).toBeVisible();
  const link = magicLink(await waitForEmail(email, { since, subject: /sign in/i }));
  await page.goto(link);
  await expect(page).toHaveURL((url) => url.pathname === "/dashboard");
}
