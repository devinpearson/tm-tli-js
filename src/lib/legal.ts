/**
 * The Terms of Use and Privacy notice (src/app/terms, src/app/privacy), consent at registration,
 * and the profile's "Your data" actions (download and delete).
 *
 * Registering records which version of the terms the person agreed to and when
 * (PendingRegistration, then User). Change TERMS_VERSION and LEGAL_LAST_UPDATED together whenever
 * the wording of either page changes in a way people should agree to again.
 *
 * Pure apart from reading the environment, and safe to import from client components (the
 * register form uses CONSENT_REQUIRED_MESSAGE), so it imports nothing that reaches the database.
 */

/** The version people agree to when they register. A date, so it sorts and reads naturally. */
export const TERMS_VERSION = "2026-11-26";

/** Shown on both pages as "Last updated". */
export const LEGAL_LAST_UPDATED = "26 November 2026";

/**
 * Both pages are drafts until the district has reviewed them; while this is true they carry a
 * visible "Draft" note.
 */
export const LEGAL_IS_DRAFT = true;

/** Who to contact when LEGAL_CONTACT_EMAIL isn't set. */
export const LEGAL_CONTACT_FALLBACK = "the district's TLI administrator";

const EMAIL_PATTERN = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/**
 * The address for privacy and terms questions: LEGAL_CONTACT_EMAIL, or null when it is unset or
 * doesn't look like an email address (the pages then name LEGAL_CONTACT_FALLBACK instead).
 */
export function legalContactEmail(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const value = env.LEGAL_CONTACT_EMAIL?.trim();
  return value && EMAIL_PATTERN.test(value) ? value : null;
}

/** What registration stores about the person's agreement. */
export function termsAcceptance(now: Date = new Date()) {
  return { termsVersion: TERMS_VERSION, termsAcceptedAt: now };
}

/** Whether the person agreed to the current version (false for accounts made before consent). */
export function hasAcceptedCurrentTerms(user: { termsVersion: string | null }): boolean {
  return user.termsVersion === TERMS_VERSION;
}

export const CONSENT_REQUIRED_MESSAGE =
  "To register, agree to the Terms of Use and confirm you have read the Privacy notice.";

// --- Your data ---------------------------------------------------------------------------------

/** Deleting an account needs the person to type their own email address. */
export function deletionConfirmed(typed: string | null | undefined, email: string): boolean {
  return !!typed && typed.trim().toLowerCase() === email.trim().toLowerCase();
}

export const DELETION_MESSAGES = {
  wrongConfirmation: "Type your email address exactly as it appears on your profile to confirm.",
  lastAdmin:
    "You're the only admin, so deleting your account would leave nobody to manage the training. Make someone else an admin first.",
} as const;

/**
 * The audit log's line for a deleted account; `person` is personLabel() from src/lib/audit.ts.
 * Only the person's own details, and the admin's when an admin deleted it for them.
 */
export function accountDeletionSummary(input: {
  person: string;
  memberNumber: string;
  completions: number;
  /** The admin who deleted it at the member's request (personLabel), if it wasn't the member. */
  byAdmin?: string;
}): string {
  const certificates =
    input.completions > 0
      ? ` ${input.completions} certificate${input.completions === 1 ? "" : "s"} deleted with it.`
      : "";
  if (input.byAdmin) {
    return `${input.byAdmin} deleted the account of ${input.person} (member ${input.memberNumber}) at their request.${certificates}`;
  }
  return `${input.person} (member ${input.memberNumber}) deleted their own account.${certificates}`;
}

/** The download's file name, e.g. tli-training-data-2026-11-26.json. */
export function exportFilename(now: Date = new Date()): string {
  return `tli-training-data-${now.toISOString().slice(0, 10)}.json`;
}

/** An admin's download of a member's data: tli-training-data-PN-02345671-2026-11-28.json. */
export function adminExportFilename(memberNumber: string, now: Date = new Date()): string {
  const safe = memberNumber.replace(/[^A-Za-z0-9-]/g, "").slice(0, 40) || "member";
  return `tli-training-data-${safe}-${now.toISOString().slice(0, 10)}.json`;
}
