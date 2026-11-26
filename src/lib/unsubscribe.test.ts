import { describe, expect, test } from "bun:test";

import {
  createUnsubscribeToken,
  listUnsubscribeHeaders,
  renderUnsubscribePage,
  unsubscribeUrl,
  verifyUnsubscribeToken,
} from "./unsubscribe";

const secret = "test-secret";

describe("unsubscribe tokens", () => {
  test("a token verifies to the user it was made for", () => {
    const token = createUnsubscribeToken("cluser123", secret);
    expect(token.startsWith("cluser123.")).toBe(true);
    expect(verifyUnsubscribeToken(token, secret)).toBe("cluser123");
  });

  test("tokens are stable, so links in old emails keep working", () => {
    expect(createUnsubscribeToken("u1", secret)).toBe(createUnsubscribeToken("u1", secret));
  });

  test("a changed user id, signature or secret is refused", () => {
    const token = createUnsubscribeToken("u1", secret);
    const signature = token.split(".")[1];
    expect(verifyUnsubscribeToken(`u2.${signature}`, secret)).toBeNull();
    expect(verifyUnsubscribeToken(`${token.slice(0, -2)}AA`, secret)).toBeNull();
    expect(verifyUnsubscribeToken(token, "other-secret")).toBeNull();
    expect(verifyUnsubscribeToken(`${token}x`, secret)).toBeNull();
  });

  test("malformed tokens are refused", () => {
    for (const bad of [null, undefined, "", "u1", ".abc", "u1.", "u 1.abc", "x".repeat(300)]) {
      expect(verifyUnsubscribeToken(bad, secret)).toBeNull();
    }
  });

  test("the key is specific to this purpose, not the raw secret", async () => {
    const { createHmac } = await import("node:crypto");
    const naive = createHmac("sha256", secret).update("u1").digest("base64url");
    expect(createUnsubscribeToken("u1", secret)).not.toBe(`u1.${naive}`);
  });

  test("needs a secret", () => {
    expect(() => createUnsubscribeToken("u1", "")).toThrow();
  });
});

describe("links and headers", () => {
  test("the URL carries the encoded token and the headers ask for one-click POST", () => {
    const url = unsubscribeUrl("https://tli.example/", "u1.a-b_c");
    expect(url).toBe("https://tli.example/unsubscribe?token=u1.a-b_c");
    expect(listUnsubscribeHeaders(url)).toEqual({
      "List-Unsubscribe": "<https://tli.example/unsubscribe?token=u1.a-b_c>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });
});

describe("renderUnsubscribePage", () => {
  test("the confirmation page posts the token back and changes nothing itself", () => {
    const html = renderUnsubscribePage("confirm", { token: "u1.sig", profileUrl: "/profile" });
    expect(html).toContain('<form method="post" action="/unsubscribe?token=u1.sig">');
    expect(html).toContain("Turn off reminder emails");
  });

  test("a hostile token can't break out of the form action", () => {
    const html = renderUnsubscribePage("confirm", {
      token: '"><script>alert(1)</script>',
      profileUrl: "/profile",
    });
    expect(html).not.toContain("<script>");
  });

  test("done and invalid pages", () => {
    expect(renderUnsubscribePage("done", { profileUrl: "/profile" })).toContain(
      "Reminder emails are off",
    );
    expect(renderUnsubscribePage("invalid", { profileUrl: "/profile" })).not.toContain("<form");
  });
});
