/**
 * The one layout every TLI email uses: a plain, branded message that reads the same as text and
 * as HTML. Inline styles and tables only (Gmail strips <style>, Outlook ignores most CSS), no
 * images, and solid light backgrounds on every block so clients that invert colours for dark mode
 * still keep text readable. Everything passed in is HTML-escaped here.
 */

export const EMAIL_BRAND = "TLI Training";
export const EMAIL_BRAND_LINE = "TLI Training — Toastmasters Leadership Institute";

export type EmailLink = { label: string; href: string };

/** A paragraph, or a list whose items may each end in a link (e.g. "Continue"). */
export type EmailBlock = string | { items: { text: string; link?: EmailLink }[] };

export type EmailContent = {
  heading: string;
  /** Shown before the button. */
  paragraphs: EmailBlock[];
  button?: EmailLink | null;
  /** Shown after the button. */
  after?: EmailBlock[];
  /** Why they got this email; small print under a rule. */
  footer: string[];
  /** Links in the footer, such as unsubscribe. */
  footerLinks?: EmailLink[];
};

export type RenderedEmail = { text: string; html: string };

const COLORS = {
  page: "#f4f4f5",
  card: "#ffffff",
  ink: "#1f2937",
  muted: "#52525b",
  rule: "#e4e4e7",
  brand: "#004165",
  buttonText: "#ffffff",
};

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Links in emails are always absolute http(s) URLs; anything else is a bug, so refuse it. */
function safeHref(href: string): string {
  if (!/^https?:\/\/[^\s]+$/i.test(href)) {
    throw new Error("Email links must be absolute http(s) URLs");
  }
  return escapeHtml(href);
}

function blockText(block: EmailBlock): string {
  if (typeof block === "string") return block;
  return block.items
    .map((item) => `- ${item.text}${item.link ? `\n  ${item.link.label}: ${item.link.href}` : ""}`)
    .join("\n");
}

function linkHtml(link: EmailLink, color: string): string {
  return `<a href="${safeHref(link.href)}" style="color:${color};text-decoration:underline;">${escapeHtml(link.label)}</a>`;
}

function blockHtml(block: EmailBlock): string {
  const p = `margin:0 0 16px 0;font-family:${FONT};font-size:16px;line-height:24px;color:${COLORS.ink};`;
  if (typeof block === "string") return `<p style="${p}">${escapeHtml(block)}</p>`;
  const items = block.items
    .map(
      (item) =>
        `<li style="margin:0 0 8px 0;font-family:${FONT};font-size:16px;line-height:24px;color:${COLORS.ink};">${escapeHtml(item.text)}${item.link ? ` &middot; ${linkHtml(item.link, COLORS.brand)}` : ""}</li>`,
    )
    .join("");
  return `<ul style="margin:0 0 16px 0;padding:0 0 0 20px;">${items}</ul>`;
}

/** A "bulletproof" button: a coloured table cell, which Outlook draws where it ignores padding on links. */
function buttonHtml(button: EmailLink): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px 0;"><tr><td bgcolor="${COLORS.brand}" style="background-color:${COLORS.brand};border-radius:6px;"><a href="${safeHref(button.href)}" style="display:inline-block;padding:12px 24px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:20px;color:${COLORS.buttonText};text-decoration:none;border-radius:6px;">${escapeHtml(button.label)}</a></td></tr></table><p style="margin:0 0 16px 0;font-family:${FONT};font-size:13px;line-height:20px;color:${COLORS.muted};">If the button doesn&#39;t work, copy this link into your browser:<br><span style="word-break:break-all;">${escapeHtml(button.href)}</span></p>`;
}

export function renderEmail(content: EmailContent): RenderedEmail {
  const after = content.after ?? [];
  const footerLinks = content.footerLinks ?? [];

  const text = [
    EMAIL_BRAND_LINE,
    "",
    content.heading,
    "",
    ...content.paragraphs.flatMap((b) => [blockText(b), ""]),
    ...(content.button ? [`${content.button.label}: ${content.button.href}`, ""] : []),
    ...after.flatMap((b) => [blockText(b), ""]),
    "--",
    ...content.footer,
    ...footerLinks.map((link) => `${link.label}: ${link.href}`),
  ]
    .join("\n")
    .trim();

  const body = [
    `<h1 style="margin:0 0 16px 0;font-family:${FONT};font-size:22px;line-height:30px;font-weight:bold;color:${COLORS.ink};">${escapeHtml(content.heading)}</h1>`,
    ...content.paragraphs.map(blockHtml),
    content.button ? buttonHtml(content.button) : "",
    ...after.map(blockHtml),
  ].join("");

  const small = `margin:0 0 8px 0;font-family:${FONT};font-size:13px;line-height:20px;color:${COLORS.muted};`;
  const footer = [
    ...content.footer.map((line) => `<p style="${small}">${escapeHtml(line)}</p>`),
    footerLinks.length
      ? `<p style="${small}">${footerLinks.map((link) => linkHtml(link, COLORS.muted)).join(" &middot; ")}</p>`
      : "",
  ].join("");

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(content.heading)}</title></head>
<body style="margin:0;padding:0;background-color:${COLORS.page};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLORS.page}" style="background-color:${COLORS.page};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
<tr><td style="padding:0 0 12px 0;font-family:${FONT};font-size:14px;line-height:20px;font-weight:bold;color:${COLORS.brand};">${escapeHtml(EMAIL_BRAND_LINE)}</td></tr>
<tr><td bgcolor="${COLORS.card}" style="background-color:${COLORS.card};border:1px solid ${COLORS.rule};border-radius:8px;padding:28px 24px 12px 24px;">${body}</td></tr>
<tr><td style="padding:16px 4px 0 4px;">${footer}</td></tr>
</table>
</td></tr></table>
</body></html>`;

  return { text, html };
}

/** The email sent when a learner completes a course. Only the learner reads it. */
export function completionEmail(input: {
  name: string;
  courseTitle: string;
  certificateCode: string;
  certificateUrl: string;
  verifyUrl: string;
}): RenderedEmail & { subject: string } {
  const subject = `You've completed ${input.courseTitle}`;
  return {
    subject,
    ...renderEmail({
      heading: subject,
      paragraphs: [
        `Congratulations, ${input.name}. You've completed ${input.courseTitle} on ${EMAIL_BRAND}.`,
        `Your certificate code is ${input.certificateCode}. You can view and download your certificate here:`,
      ],
      button: { label: "View your certificate", href: input.certificateUrl },
      after: [`Anyone can check the certificate is genuine at ${input.verifyUrl}`],
      footer: [`You're getting this email because you completed a course on ${EMAIL_BRAND}.`],
    }),
  };
}
