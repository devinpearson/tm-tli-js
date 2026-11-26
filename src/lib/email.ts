import nodemailer from "nodemailer";

/**
 * Sending email. With EMAIL_SERVER (an SMTP URL) set, messages go through nodemailer from
 * EMAIL_FROM. Without it (local development) they are printed to the server log instead, subject
 * and text body included, so sign-in links can be copied from there. With EMAIL_SERVER set,
 * bodies are never logged: they can hold sign-in links.
 */

export const EMAIL_FROM = process.env.EMAIL_FROM ?? "TLI Training <noreply@tli.local>";

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
};

type Transport = { sendMail(mail: Record<string, unknown>): Promise<unknown> };

export type EmailSenderOptions = {
  server: string | undefined;
  from: string;
  createTransport?: (server: string) => Transport;
  log?: (line: string) => void;
};

/** A sender for the given settings; sendEmail below is the one the app uses. */
export function createEmailSender(options: EmailSenderOptions) {
  const createTransport =
    options.createTransport ?? ((server: string) => nodemailer.createTransport(server));
  const log = options.log ?? ((line: string) => console.log(line));
  let transport: Transport | null = null;

  return async function send(message: EmailMessage): Promise<{ delivered: boolean }> {
    if (!options.server) {
      log(`\n[TLI] Email to ${message.to}: ${message.subject}\n${message.text}\n`);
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
  defaultSender ??= createEmailSender({ server: process.env.EMAIL_SERVER, from: EMAIL_FROM });
  return defaultSender(message);
}
