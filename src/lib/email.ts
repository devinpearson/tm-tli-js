import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import nodemailer from "nodemailer";
import { logger } from "@/lib/logger";

/**
 * Sending email. With EMAIL_SERVER (an SMTP URL) set, messages go through nodemailer from
 * EMAIL_FROM. Without it (local development) they are printed to the server log instead, subject
 * and text body included, so sign-in links can be copied from there. With EMAIL_SERVER set,
 * bodies are never logged: they can hold sign-in links.
 *
 * Development and end-to-end tests can also keep an outbox: with EMAIL_OUTBOX_DIR set and no
 * EMAIL_SERVER, each message is written there as a JSON file as well as logged, so the Playwright
 * tests (e2e/) can read the sign-in links. See emailOutboxDir for when it is on.
 */

export const EMAIL_FROM = process.env.EMAIL_FROM ?? "TLI Training <noreply@tli.local>";

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
};

/**
 * Where to write the development/test outbox, or null when it is off. It needs all of:
 *
 * - EMAIL_OUTBOX_DIR set;
 * - no EMAIL_SERVER: with real delivery configured there is nothing to stand in for;
 * - NODE_ENV other than "production", or TLI_E2E=1. `next build` + `next start` always run as
 *   production, so the e2e server (e2e/serve.sh) sets TLI_E2E=1 explicitly. Production
 *   (deploy/compose.yml) sets neither variable, so a stray EMAIL_OUTBOX_DIR alone can't turn it on.
 *
 * It only ever applies where emails are already printed to the log, so it exposes nothing the log
 * doesn't.
 */
export function emailOutboxDir(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const dir = env.EMAIL_OUTBOX_DIR?.trim();
  if (!dir || env.EMAIL_SERVER) return null;
  if (env.NODE_ENV === "production" && env.TLI_E2E !== "1") return null;
  return dir;
}

/** Writes one message to the outbox as `<time>-<random>.json`. */
export async function writeToOutbox(dir: string, message: EmailMessage, now = new Date()) {
  await mkdir(dir, { recursive: true });
  const name = `${now.getTime()}-${randomUUID()}.json`;
  const file = path.join(dir, name);
  await writeFile(file, JSON.stringify({ ...message, sentAt: now.toISOString() }, null, 2));
  return file;
}

type Transport = { sendMail(mail: Record<string, unknown>): Promise<unknown> };

export type EmailSenderOptions = {
  server: string | undefined;
  from: string;
  createTransport?: (server: string) => Transport;
  log?: (line: string) => void;
  /** Also write unsent messages here (see emailOutboxDir). Ignored when `server` is set. */
  outboxDir?: string | null;
  /** Print whole unsent emails to the log (default true; see logEmailBodies). */
  logBodies?: boolean;
};

/**
 * Whether unsent emails are printed in full. Always in development and tests; in production only
 * with EMAIL_LOG_BODIES=true, because they hold addresses and working sign-in links.
 */
export function logEmailBodies(
  env: { NODE_ENV?: string; EMAIL_LOG_BODIES?: string } = process.env,
): boolean {
  return env.NODE_ENV !== "production" || env.EMAIL_LOG_BODIES === "true";
}

/** A sender for the given settings; sendEmail below is the one the app uses. */
export function createEmailSender(options: EmailSenderOptions) {
  const createTransport =
    options.createTransport ?? ((server: string) => nodemailer.createTransport(server));
  const log = options.log ?? ((line: string) => console.log(line));
  let transport: Transport | null = null;

  // Printing whole emails (addresses and working sign-in links) is for development. In production
  // it needs EMAIL_LOG_BODIES=true, e.g. once to sign the first admin in before SMTP is set up.
  const logBodies = options.logBodies ?? true;

  return async function send(message: EmailMessage): Promise<{ delivered: boolean }> {
    if (!options.server) {
      if (logBodies) {
        log(`\n[TLI] Email to ${message.to}: ${message.subject}\n${message.text}\n`);
      } else {
        logger.warn("Email not sent: EMAIL_SERVER is not set", { subject: message.subject });
      }
      if (options.outboxDir) await writeToOutbox(options.outboxDir, message);
      return { delivered: false };
    }
    transport ??= createTransport(options.server);
    await transport.sendMail({
      from: options.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      headers: message.headers,
    });
    return { delivered: true };
  };
}

let defaultSender: ReturnType<typeof createEmailSender> | null = null;

/** Sends (or, without EMAIL_SERVER, logs) one email. Throws if the SMTP server refuses it. */
export function sendEmail(message: EmailMessage) {
  defaultSender ??= createEmailSender({
    server: process.env.EMAIL_SERVER,
    from: EMAIL_FROM,
    outboxDir: emailOutboxDir(),
    logBodies: logEmailBodies(),
  });
  return defaultSender(message);
}
