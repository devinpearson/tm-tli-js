import { describe, expect, test } from "bun:test";

import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { createEmailSender, emailOutboxDir, logEmailBodies, writeToOutbox } from "./email";

const message = {
  to: "learner@example.test",
  subject: "Sign in to TLI Training",
  text: "Sign in: https://tli.example/api/auth/callback/email?token=secret",
  html: "<p>Sign in</p>",
};

describe("createEmailSender", () => {
  test("without an SMTP server, prints the subject and text and sends nothing", async () => {
    const lines: string[] = [];
    let created = 0;
    const send = createEmailSender({
      server: undefined,
      from: "TLI <noreply@example.test>",
      log: (line) => lines.push(line),
      createTransport: () => {
        created += 1;
        return { sendMail: async () => ({}) };
      },
    });
    expect(await send(message)).toEqual({ delivered: false });
    expect(created).toBe(0);
    expect(lines.join("\n")).toContain(message.subject);
    expect(lines.join("\n")).toContain("token=secret");
  });

  test("with an SMTP server, sends from EMAIL_FROM with headers and logs nothing", async () => {
    const lines: string[] = [];
    const sent: Record<string, unknown>[] = [];
    const servers: string[] = [];
    const send = createEmailSender({
      server: "smtp://user:pass@smtp.example.test:587",
      from: "TLI <noreply@example.test>",
      log: (line) => lines.push(line),
      createTransport: (server) => {
        servers.push(server);
        return {
          sendMail: async (mail) => {
            sent.push(mail);
          },
        };
      },
    });
    await send({ ...message, headers: { "List-Unsubscribe": "<https://x.example>" } });
    await send(message);
    expect(servers).toEqual(["smtp://user:pass@smtp.example.test:587"]);
    expect(sent[0]).toMatchObject({
      from: "TLI <noreply@example.test>",
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      headers: { "List-Unsubscribe": "<https://x.example>" },
    });
    expect(lines).toEqual([]);
  });
});

describe("unsent emails in production", () => {
  const message = {
    to: "learner@example.test",
    subject: "Sign in to TLI Training",
    text: "https://tli.example/api/auth/callback/email?token=secret-token",
    html: "<p>link</p>",
  };

  test("whole emails are printed only in development, or when explicitly allowed", () => {
    expect(logEmailBodies({ NODE_ENV: "development" })).toBe(true);
    expect(logEmailBodies({ NODE_ENV: "test" })).toBe(true);
    expect(logEmailBodies({ NODE_ENV: "production" })).toBe(false);
    expect(logEmailBodies({ NODE_ENV: "production", EMAIL_LOG_BODIES: "true" })).toBe(true);
    expect(logEmailBodies({ NODE_ENV: "production", EMAIL_LOG_BODIES: "1" })).toBe(false);
  });

  test("with bodies off, neither the address nor the link reaches the log", async () => {
    const lines: string[] = [];
    const send = createEmailSender({
      server: undefined,
      from: "TLI <noreply@example.test>",
      log: (line) => lines.push(line),
      logBodies: false,
    });
    expect(await send(message)).toEqual({ delivered: false });
    expect(lines.join("\n")).not.toContain("secret-token");
    expect(lines.join("\n")).not.toContain("learner@example.test");
  });
});

describe("email outbox (end-to-end tests)", () => {
  test("is used only without SMTP, and in production only with TLI_E2E=1", () => {
    expect(emailOutboxDir({ EMAIL_OUTBOX_DIR: "/tmp/out" })).toBe("/tmp/out");
    expect(emailOutboxDir({ EMAIL_OUTBOX_DIR: "  " })).toBeNull();
    expect(emailOutboxDir({ EMAIL_OUTBOX_DIR: "/tmp/out", EMAIL_SERVER: "smtp://x" })).toBeNull();
    expect(emailOutboxDir({ EMAIL_OUTBOX_DIR: "/tmp/out", NODE_ENV: "production" })).toBeNull();
    expect(
      emailOutboxDir({ EMAIL_OUTBOX_DIR: "/tmp/out", NODE_ENV: "production", TLI_E2E: "1" }),
    ).toBe("/tmp/out");
  });

  test("writes each message as a JSON file", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "tli-outbox-"));
    try {
      const message = { to: "a@example.test", subject: "Hello", text: "Body", html: "<p>Body</p>" };
      const file = await writeToOutbox(dir, message, new Date("2026-11-26T12:00:00Z"));
      expect(await readdir(dir)).toEqual([path.basename(file)]);
      const saved = JSON.parse(await readFile(file, "utf8"));
      expect(saved).toEqual({ ...message, sentAt: "2026-11-26T12:00:00.000Z" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
