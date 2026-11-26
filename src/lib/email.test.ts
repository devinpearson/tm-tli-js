import { describe, expect, test } from "bun:test";

import { createEmailSender } from "./email";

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
