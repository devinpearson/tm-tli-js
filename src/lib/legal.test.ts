import { describe, expect, test } from "bun:test";

import {
  accountDeletionSummary,
  adminExportFilename,
  deletionConfirmed,
  exportFilename,
  hasAcceptedCurrentTerms,
  legalContactEmail,
  TERMS_VERSION,
  termsAcceptance,
} from "./legal";

describe("legalContactEmail", () => {
  test("uses LEGAL_CONTACT_EMAIL when it is an address", () => {
    expect(legalContactEmail({ LEGAL_CONTACT_EMAIL: " privacy@district.example " })).toBe(
      "privacy@district.example",
    );
  });

  test("is null when unset, blank or not an address", () => {
    expect(legalContactEmail({})).toBeNull();
    expect(legalContactEmail({ LEGAL_CONTACT_EMAIL: "  " })).toBeNull();
    expect(legalContactEmail({ LEGAL_CONTACT_EMAIL: "not an email" })).toBeNull();
    expect(legalContactEmail({ LEGAL_CONTACT_EMAIL: "<a@b.c>" })).toBeNull();
  });
});

describe("terms acceptance", () => {
  test("records the current version and the time", () => {
    const now = new Date("2026-11-26T10:00:00Z");
    expect(termsAcceptance(now)).toEqual({ termsVersion: TERMS_VERSION, termsAcceptedAt: now });
  });

  test("only the current version counts as accepted", () => {
    expect(hasAcceptedCurrentTerms({ termsVersion: TERMS_VERSION })).toBe(true);
    expect(hasAcceptedCurrentTerms({ termsVersion: "2020-01-01" })).toBe(false);
    expect(hasAcceptedCurrentTerms({ termsVersion: null })).toBe(false);
  });

  test("the version is a date", () => {
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("deletionConfirmed", () => {
  test("accepts the person's own email, ignoring case and spaces", () => {
    expect(deletionConfirmed(" Pat@Example.test ", "pat@example.test")).toBe(true);
  });

  test("refuses anything else", () => {
    expect(deletionConfirmed("", "pat@example.test")).toBe(false);
    expect(deletionConfirmed(null, "pat@example.test")).toBe(false);
    expect(deletionConfirmed(undefined, "pat@example.test")).toBe(false);
    expect(deletionConfirmed("pat@example", "pat@example.test")).toBe(false);
    expect(deletionConfirmed("DELETE", "pat@example.test")).toBe(false);
  });
});

describe("accountDeletionSummary", () => {
  const user = { person: "Pat Lee <pat@example.test>", memberNumber: "PN-1" };

  test("names the person and counts certificates", () => {
    expect(accountDeletionSummary({ ...user, completions: 2 })).toBe(
      "Pat Lee <pat@example.test> (member PN-1) deleted their own account. 2 certificates deleted with it.",
    );
    expect(accountDeletionSummary({ ...user, completions: 1 })).toContain("1 certificate deleted");
  });

  test("names the admin who deleted it at the member's request (8.6)", () => {
    expect(
      accountDeletionSummary({ ...user, completions: 1, byAdmin: "Karin Admin <k@example.test>" }),
    ).toBe(
      "Karin Admin <k@example.test> deleted the account of Pat Lee <pat@example.test> (member PN-1) at their request. 1 certificate deleted with it.",
    );
  });

  test("leaves out certificates when there were none", () => {
    expect(accountDeletionSummary({ ...user, completions: 0 })).toBe(
      "Pat Lee <pat@example.test> (member PN-1) deleted their own account.",
    );
  });
});

test("exportFilename uses the UTC date", () => {
  expect(exportFilename(new Date("2026-11-26T23:30:00Z"))).toBe(
    "tli-training-data-2026-11-26.json",
  );
});

describe("adminExportFilename", () => {
  test("names the member, keeping only safe characters", () => {
    const now = new Date("2026-11-28T10:00:00Z");
    expect(adminExportFilename("PN-02345671", now)).toBe(
      "tli-training-data-PN-02345671-2026-11-28.json",
    );
    expect(adminExportFilename('../"x"', now)).toBe("tli-training-data-x-2026-11-28.json");
    expect(adminExportFilename("", now)).toBe("tli-training-data-member-2026-11-28.json");
  });
});
