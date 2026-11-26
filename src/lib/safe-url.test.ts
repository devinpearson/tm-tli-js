import { describe, expect, test } from "bun:test";

import { isBlankOrSafeUrl, isSafeUrl } from "./safe-url";

describe("isSafeUrl", () => {
  test("accepts paths on this site", () => {
    expect(isSafeUrl("/files/checklist.pdf")).toBe(true);
    expect(isSafeUrl("/videos/intro.mp4?v=2#t=10")).toBe(true);
    expect(isSafeUrl("/")).toBe(true);
  });

  test("accepts absolute https links", () => {
    expect(isSafeUrl("https://example.com/checklist.pdf")).toBe(true);
    expect(isSafeUrl("HTTPS://example.com")).toBe(true);
    expect(isSafeUrl("https://example.com:8443/a?b=c#d")).toBe(true);
  });

  test("refuses script and data URLs", () => {
    expect(isSafeUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeUrl("JaVaScRiPt:alert(1)")).toBe(false);
    expect(isSafeUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeUrl("vbscript:msgbox(1)")).toBe(false);
  });

  test("refuses plain http and other schemes", () => {
    expect(isSafeUrl("http://example.com/file.pdf")).toBe(false);
    expect(isSafeUrl("http://localhost:3000/file.pdf")).toBe(false);
    expect(isSafeUrl("ftp://example.com/file.pdf")).toBe(false);
    expect(isSafeUrl("mailto:someone@example.com")).toBe(false);
  });

  test("refuses paths that browsers resolve to another host", () => {
    expect(isSafeUrl("//evil.example/file.pdf")).toBe(false);
    expect(isSafeUrl("/\\evil.example")).toBe(false);
    expect(isSafeUrl("/\t/evil.example")).toBe(false);
    expect(isSafeUrl("/\n/evil.example")).toBe(false);
  });

  test("refuses relative paths, bare hosts and malformed links", () => {
    expect(isSafeUrl("files/checklist.pdf")).toBe(false);
    expect(isSafeUrl("example.com/checklist.pdf")).toBe(false);
    expect(isSafeUrl("https://")).toBe(false);
    expect(isSafeUrl("https:example.com")).toBe(false);
    expect(isSafeUrl("")).toBe(false);
  });

  test("refuses whitespace, control characters and embedded credentials", () => {
    expect(isSafeUrl(" /files/checklist.pdf")).toBe(false);
    expect(isSafeUrl("/files/my checklist.pdf")).toBe(false);
    expect(isSafeUrl("java\u0000script:alert(1)")).toBe(false);
    expect(isSafeUrl("https://bank.example@evil.example/")).toBe(false);
    expect(isSafeUrl("https://user:pass@example.com/")).toBe(false);
  });
});

describe("isBlankOrSafeUrl", () => {
  test("blank means no link", () => {
    expect(isBlankOrSafeUrl("")).toBe(true);
    expect(isBlankOrSafeUrl("   ")).toBe(true);
    expect(isBlankOrSafeUrl(null)).toBe(true);
    expect(isBlankOrSafeUrl(undefined)).toBe(true);
  });

  test("ignores surrounding spaces but still checks the link", () => {
    expect(isBlankOrSafeUrl("  /files/checklist.pdf  ")).toBe(true);
    expect(isBlankOrSafeUrl("  https://example.com/a.pdf")).toBe(true);
    expect(isBlankOrSafeUrl(" javascript:alert(1) ")).toBe(false);
    expect(isBlankOrSafeUrl("http://example.com")).toBe(false);
  });
});
