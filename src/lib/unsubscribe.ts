import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

import { EMAIL_BRAND_LINE, escapeHtml } from "@/lib/email-templates";

/**
 * One-click unsubscribe from reminder emails, without signing in.
 *
 * A token is `<userId>.<signature>`, the signature being an HMAC-SHA256 of the user id under a key
 * derived from AUTH_SECRET for this purpose only (HKDF), so it can't be confused with anything
 * else signed with that secret. Tokens don't expire: an old reminder's link should still work.
 * Rotating AUTH_SECRET invalidates every link already sent.
 */

const PURPOSE = "tli/unsubscribe-reminders/v1";
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function signingKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "tli", PURPOSE, 32));
}

function sign(userId: string, secret: string): Buffer {
  return createHmac("sha256", signingKey(secret)).update(userId).digest();
}

function requireSecret(secret: string | undefined): string {
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return secret;
}

export function createUnsubscribeToken(
  userId: string,
  secret: string | undefined = process.env.AUTH_SECRET,
): string {
  if (!USER_ID_PATTERN.test(userId)) throw new Error("Unexpected user id");
  return `${userId}.${sign(userId, requireSecret(secret)).toString("base64url")}`;
}

/** The user id a token was made for, or null if it isn't one of ours. Constant-time check. */
export function verifyUnsubscribeToken(
  token: string | null | undefined,
  secret: string | undefined = process.env.AUTH_SECRET,
): string | null {
  if (!token || token.length > 200) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const userId = token.slice(0, dot);
  if (!USER_ID_PATTERN.test(userId)) return null;
  const given = Buffer.from(token.slice(dot + 1), "base64url");
  const expected = sign(userId, requireSecret(secret));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return userId;
}

/** The link in each reminder; GET shows a confirmation page, POST turns reminders off. */
export function unsubscribeUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/unsubscribe?token=${encodeURIComponent(token)}`;
}

/** RFC 2369 and RFC 8058 headers: mail clients show an unsubscribe button that POSTs to the URL. */
export function listUnsubscribeHeaders(url: string): Record<string, string> {
  return {
    "List-Unsubscribe": `<${url}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

export type UnsubscribePageState = "confirm" | "done" | "invalid";

/**
 * The /unsubscribe page, a small self-contained HTML document (it's served by a route handler so
 * the same URL can take the RFC 8058 POST). The token only goes into an escaped form action.
 */
export function renderUnsubscribePage(
  state: UnsubscribePageState,
  options: { token?: string; profileUrl: string },
): string {
  const content: Record<UnsubscribePageState, { title: string; body: string }> = {
    confirm: {
      title: "Stop reminder emails?",
      body: `<p>We send an occasional reminder when you've started a course but haven't finished it. You'll still get sign-in emails and certificates when you complete a course.</p>
<form method="post" action="/unsubscribe?token=${escapeHtml(encodeURIComponent(options.token ?? ""))}"><button type="submit">Turn off reminder emails</button></form>
<p class="muted">You can turn them back on any time on your <a href="${escapeHtml(options.profileUrl)}">profile</a>.</p>`,
    },
    done: {
      title: "Reminder emails are off",
      body: `<p>You won't get any more reminders about unfinished courses. You'll still get sign-in emails and certificates when you complete a course.</p>
<p class="muted">Changed your mind? Turn them back on on your <a href="${escapeHtml(options.profileUrl)}">profile</a>.</p>`,
    },
    invalid: {
      title: "This link doesn't work",
      body: `<p>The unsubscribe link is incomplete or out of date. Copy the whole link from the email, or sign in and turn reminder emails off on your <a href="${escapeHtml(options.profileUrl)}">profile</a>.</p>`,
    },
  };
  const { title, body } = content[state];
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><meta name="color-scheme" content="light dark"><title>${escapeHtml(title)} | TLI Training</title>
<style>
:root{color-scheme:light dark;--bg:#f4f4f5;--card:#fff;--ink:#1f2937;--muted:#52525b;--rule:#e4e4e7;--brand:#004165;--link:#004165}
@media (prefers-color-scheme:dark){:root{--bg:#18181b;--card:#27272a;--ink:#f4f4f5;--muted:#a1a1aa;--rule:#3f3f46;--link:#7cc4f0}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
main{max-width:560px;margin:0 auto;padding:24px 16px}
.brand{font-size:14px;font-weight:600;color:var(--muted);margin:0 0 12px}
.card{background:var(--card);border:1px solid var(--rule);border-radius:8px;padding:24px}
h1{font-size:22px;line-height:1.3;margin:0 0 12px}
p{margin:0 0 16px}.muted{color:var(--muted);font-size:14px;margin:0}
a{color:var(--link)}
button{min-height:44px;padding:10px 20px;border:0;border-radius:6px;background:var(--brand);color:#fff;font:inherit;font-weight:600;cursor:pointer;margin:0 0 16px}
button:focus-visible{outline:3px solid var(--link);outline-offset:2px}
</style></head>
<body><main><p class="brand">${escapeHtml(EMAIL_BRAND_LINE)}</p><div class="card"><h1>${escapeHtml(title)}</h1>
${body}
</div></main></body></html>`;
}
