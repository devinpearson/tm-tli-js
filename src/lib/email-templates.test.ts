import { describe, expect, test } from "bun:test";

import { completionEmail, EMAIL_BRAND_LINE, escapeHtml, renderEmail } from "./email-templates";

/** The visible text of the HTML, roughly as a mail client shows it. */
function visibleText(html: string): string {
  return html
    .replace(/<title>[^<]*<\/title>/, "")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&middot;", "·")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ");
}

describe("escapeHtml", () => {
  test("escapes markup and quotes", () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });
});

describe("renderEmail", () => {
  const content = {
    heading: "Hello <Bob> & co",
    paragraphs: [
      "First <b>paragraph</b>",
      {
        items: [
          { text: "Course <one>", link: { label: "Continue", href: "https://t.example/c/1" } },
        ],
      },
    ],
    button: { label: 'Go "now"', href: "https://t.example/go?a=1&b=2" },
    after: ["After the button"],
    footer: ["Why you got this"],
    footerLinks: [{ label: "Unsubscribe", href: "https://t.example/unsubscribe?token=a.b" }],
  };

  test("escapes every piece of content in the HTML", () => {
    const { html } = renderEmail(content);
    expect(html).not.toContain("<Bob>");
    expect(html).not.toContain("<b>paragraph</b>");
    expect(html).not.toContain("<one>");
    expect(html).toContain("Hello &lt;Bob&gt; &amp; co");
    expect(html).toContain("First &lt;b&gt;paragraph&lt;/b&gt;");
    expect(html).toContain('href="https://t.example/go?a=1&amp;b=2"');
    expect(html).toContain("Go &quot;now&quot;");
  });

  test("the text and HTML carry the same content", () => {
    const { text, html } = renderEmail(content);
    const visible = visibleText(html);
    for (const piece of [
      EMAIL_BRAND_LINE,
      "Hello <Bob> & co",
      "First <b>paragraph</b>",
      "Course <one>",
      "Continue",
      'Go "now"',
      "https://t.example/go?a=1&b=2",
      "https://t.example/c/1",
      "After the button",
      "Why you got this",
      "Unsubscribe",
      "https://t.example/unsubscribe?token=a.b",
    ]) {
      expect(text).toContain(piece);
      expect(visible.includes(piece) || html.includes(escapeHtml(piece))).toBe(true);
    }
  });

  test("uses inline styles only: no style blocks, scripts or images", () => {
    const { html } = renderEmail(content);
    expect(html).not.toMatch(/<style|<script|<img|<link/i);
    expect(html).toContain('name="color-scheme"');
  });

  test("refuses links that aren't absolute http(s) URLs", () => {
    expect(() =>
      renderEmail({ ...content, button: { label: "x", href: "javascript:alert(1)" } }),
    ).toThrow();
    expect(() => renderEmail({ ...content, button: { label: "x", href: "/relative" } })).toThrow();
  });

  test("works without a button", () => {
    const { text, html } = renderEmail({ heading: "H", paragraphs: ["P"], footer: ["F"] });
    expect(text).toBe(`${EMAIL_BRAND_LINE}\n\nH\n\nP\n\n--\nF`);
    expect(html).not.toContain('bgcolor="#004165"');
  });
});

describe("completionEmail", () => {
  test("names the course and links to the certificate with its code", () => {
    const message = completionEmail({
      name: "Ana <Admin>",
      courseTitle: "Club Officer Essentials",
      certificateCode: "TLI-7K3M-Q9TB",
      certificateUrl: "https://tli.example/certificates/TLI-7K3M-Q9TB",
      verifyUrl: "https://tli.example/verify/TLI-7K3M-Q9TB",
    });
    expect(message.subject).toBe("You've completed Club Officer Essentials");
    for (const part of [message.text, message.html]) {
      expect(part).toContain("TLI-7K3M-Q9TB");
      expect(part).toContain("https://tli.example/certificates/TLI-7K3M-Q9TB");
      expect(part).toContain("https://tli.example/verify/TLI-7K3M-Q9TB");
    }
    expect(message.html).toContain("Ana &lt;Admin&gt;");
  });
});
