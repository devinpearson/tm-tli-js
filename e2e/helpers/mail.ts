/**
 * Reading the e2e server's outbox: with EMAIL_OUTBOX_DIR set (src/lib/email.ts) every email is
 * written there as `<time>-<uuid>.json`.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { expect } from "@playwright/test";

import { OUTBOX_DIR } from "./env";

export type OutboxEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  sentAt: string;
};

async function readOutbox(): Promise<OutboxEmail[]> {
  let names: string[];
  try {
    names = await readdir(OUTBOX_DIR);
  } catch {
    return [];
  }
  const emails = await Promise.all(
    names
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map(async (name) => {
        try {
          return JSON.parse(await readFile(path.join(OUTBOX_DIR, name), "utf8")) as OutboxEmail;
        } catch {
          return null; // still being written
        }
      }),
  );
  return emails.filter((email): email is OutboxEmail => email !== null);
}

/** Waits for the newest email to `to` sent at or after `since` (and matching `subject`). */
export async function waitForEmail(
  to: string,
  options: { since: Date; subject?: RegExp; timeout?: number },
): Promise<OutboxEmail> {
  let found: OutboxEmail | undefined;
  await expect
    .poll(
      async () => {
        const emails = await readOutbox();
        found = emails
          .filter(
            (email) =>
              email.to.toLowerCase() === to.toLowerCase() &&
              new Date(email.sentAt) >= options.since &&
              (!options.subject || options.subject.test(email.subject)),
          )
          .at(-1);
        return found ? found.subject : null;
      },
      { message: `an email to ${to}`, timeout: options.timeout ?? 15_000 },
    )
    .not.toBeNull();
  return found as OutboxEmail;
}

/** The Auth.js sign-in (or registration confirmation) link in an email. */
export function magicLink(email: OutboxEmail): string {
  const match = email.text.match(/https?:\/\/\S+\/api\/auth\/callback\/email\?\S+/);
  if (!match) throw new Error(`No sign-in link in "${email.subject}":\n${email.text}`);
  return match[0];
}
