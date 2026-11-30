import { describe, expect, test } from "bun:test";

import {
  buildLinkEmail,
  type EmailAccountState,
  isRegistrationBlock,
  linkEmailKind,
  linkUseBlock,
  PENDING_REGISTRATION_TTL_MS,
  userFieldsFromPending,
} from "./registration";

const now = new Date("2026-11-26T12:00:00Z");
const fresh = { memberNumber: "12345678", updatedAt: new Date(now.getTime() - 60_000) };
const stale = {
  memberNumber: "12345678",
  updatedAt: new Date(now.getTime() - PENDING_REGISTRATION_TTL_MS - 1),
};

function state(overrides: Partial<EmailAccountState>): EmailAccountState {
  return { hasAccount: false, pending: null, memberNumberTaken: false, ...overrides };
}

describe("linkEmailKind", () => {
  test("an existing account gets a sign-in link, whatever is pending", () => {
    expect(linkEmailKind(state({ hasAccount: true }), now)).toBe("sign-in");
    expect(linkEmailKind(state({ hasAccount: true, pending: fresh }), now)).toBe("sign-in");
  });

  test("a fresh registration gets the confirmation link", () => {
    expect(linkEmailKind(state({ pending: fresh }), now)).toBe("finish-registration");
  });

  test("a registration with someone else's member number gets no link", () => {
    expect(linkEmailKind(state({ pending: fresh, memberNumberTaken: true }), now)).toBe(
      "member-number-taken",
    );
  });

  test("an unknown or expired address is told to register", () => {
    expect(linkEmailKind(state({}), now)).toBe("no-account");
    expect(linkEmailKind(state({ pending: stale }), now)).toBe("no-account");
  });
});

describe("linkUseBlock", () => {
  test("existing accounts and fresh registrations may sign in", () => {
    expect(linkUseBlock(state({ hasAccount: true }), now)).toBeNull();
    expect(linkUseBlock(state({ pending: fresh }), now)).toBeNull();
  });

  test("no account is created without a fresh registration", () => {
    expect(linkUseBlock(state({}), now)).toBe("no-registration");
    expect(linkUseBlock(state({ pending: stale }), now)).toBe("no-registration");
  });

  test("a member number claimed in the meantime blocks the new account", () => {
    expect(linkUseBlock(state({ pending: fresh, memberNumberTaken: true }), now)).toBe(
      "member-number-taken",
    );
  });
});

describe("buildLinkEmail", () => {
  const url = "https://tli.example/api/auth/callback/email?token=abc&email=a%40b.c";
  const site = "https://tli.example";

  test("only sign-in and confirmation emails carry the sign-in link", () => {
    expect(buildLinkEmail("sign-in", url, site).text).toContain(url);
    expect(buildLinkEmail("finish-registration", url, site).text).toContain(url);
    expect(buildLinkEmail("member-number-taken", url, site).text).not.toContain(url);
    expect(buildLinkEmail("no-account", url, site).text).not.toContain(url);
    expect(buildLinkEmail("no-account", url, site).text).toContain(`${site}/register`);
  });

  test("the register-first email says where to find the member number", () => {
    expect(buildLinkEmail("no-account", url, site).text).toContain(
      "https://toastmasters.org/myhome/profile",
    );
  });

  test("sign-in emails say there's no password and to open the link in the browser (9.1)", () => {
    for (const kind of ["sign-in", "finish-registration"] as const) {
      const { text } = buildLinkEmail(kind, url, site);
      expect(text).toContain("There's no password");
      expect(text).toContain("open it in your browser");
    }
    expect(buildLinkEmail("no-account", url, site).text).not.toContain("no password");
  });

  test("the link is escaped in the HTML", () => {
    expect(buildLinkEmail("sign-in", url, site).html).toContain("token=abc&amp;email=a%40b.c");
  });

  test("links say they last 24 hours, never that they expire soon", () => {
    for (const kind of ["sign-in", "finish-registration"] as const) {
      const message = buildLinkEmail(kind, url, site);
      expect(message.text).toContain("expires in 24 hours");
      expect(message.html).toContain("expires in 24 hours");
    }
    for (const kind of [
      "sign-in",
      "finish-registration",
      "member-number-taken",
      "no-account",
    ] as const) {
      const message = buildLinkEmail(kind, url, site);
      expect(`${message.text}${message.html}`.toLowerCase()).not.toContain("soon");
      expect(message.html).toContain("TLI Training");
      expect(message.text).toContain(message.subject);
    }
  });
});

describe("isRegistrationBlock", () => {
  test("accepts only known reasons", () => {
    expect(isRegistrationBlock("member-number-taken")).toBe(true);
    expect(isRegistrationBlock("toString")).toBe(false);
    expect(isRegistrationBlock(null)).toBe(false);
  });
});

describe("userFieldsFromPending", () => {
  test("copies the profile and the terms agreement, and nothing else", () => {
    const acceptedAt = new Date("2026-11-26T09:00:00Z");
    const pending = {
      id: "pending-1",
      email: "pat@example.test",
      createdAt: acceptedAt,
      updatedAt: acceptedAt,
      name: "Pat Lee",
      memberNumber: "PN-1",
      clubNumber: "9682",
      clubName: "Speakers Corner",
      district: "74",
      division: "B",
      area: "B3",
      officerRole: "VP Education",
      additionalOfficerRoles: ["Club Treasurer"],
      termLabel: "2026-2027",
      termsVersion: "2026-11-26",
      termsAcceptedAt: acceptedAt,
    };

    expect(userFieldsFromPending(pending)).toEqual({
      name: "Pat Lee",
      memberNumber: "PN-1",
      clubNumber: "9682",
      clubName: "Speakers Corner",
      district: "74",
      division: "B",
      area: "B3",
      officerRole: "VP Education",
      additionalOfficerRoles: ["Club Treasurer"],
      termLabel: "2026-2027",
      termsVersion: "2026-11-26",
      termsAcceptedAt: acceptedAt,
    });
  });
});
