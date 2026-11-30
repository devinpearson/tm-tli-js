/**
 * Registration by email confirmation.
 *
 * Registering stores a PendingRegistration and emails a link; the User is only created when the
 * link is used (createUser in src/lib/auth.ts). Nothing the browser sees depends on whether an
 * email address or member number is already registered: the register API always answers the same
 * way, and every sign-in request "succeeds". The difference only shows in the email, which only
 * the owner of the address can read.
 */

import { EMAIL_BRAND, type EmailLink, renderEmail } from "@/lib/email-templates";
import { MEMBER_PROFILE_URL } from "@/lib/toastmasters-links";

/** How long a pending registration stays usable. Matches the sign-in link's lifetime. */
export const PENDING_REGISTRATION_TTL_MS = 24 * 60 * 60 * 1000;

/** Pending registrations older than this are deleted when someone next registers. */
export const PENDING_REGISTRATION_CLEANUP_MS = 7 * 24 * 60 * 60 * 1000;

export type PendingSummary = { memberNumber: string; updatedAt: Date };

export type EmailAccountState = {
  /** A User with this email exists. */
  hasAccount: boolean;
  /** The pending registration for this email, if any. */
  pending: PendingSummary | null;
  /** The pending registration's member number already belongs to another User. */
  memberNumberTaken: boolean;
};

/** The pending registration's fields that become the User's (createUser in src/lib/auth.ts). */
export type PendingAccountFields = {
  name: string;
  memberNumber: string;
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  officerRole: string | null;
  additionalOfficerRoles: string[];
  termLabel: string | null;
  termsVersion: string | null;
  termsAcceptedAt: Date | null;
};

/**
 * What the new User copies from its pending registration, including which Terms of Use version
 * the person agreed to and when (src/lib/legal.ts).
 */
export function userFieldsFromPending(pending: PendingAccountFields): PendingAccountFields {
  return {
    name: pending.name,
    memberNumber: pending.memberNumber,
    clubNumber: pending.clubNumber,
    clubName: pending.clubName,
    district: pending.district,
    division: pending.division,
    area: pending.area,
    officerRole: pending.officerRole,
    additionalOfficerRoles: pending.additionalOfficerRoles,
    termLabel: pending.termLabel,
    termsVersion: pending.termsVersion,
    termsAcceptedAt: pending.termsAcceptedAt,
  };
}

export function isPendingFresh(pending: PendingSummary | null, now: Date): boolean {
  return !!pending && now.getTime() - pending.updatedAt.getTime() <= PENDING_REGISTRATION_TTL_MS;
}

/** Which email to send when someone asks for a link for this address. */
export type LinkEmailKind =
  | "sign-in"
  | "finish-registration"
  | "member-number-taken"
  | "no-account";

export function linkEmailKind(state: EmailAccountState, now: Date): LinkEmailKind {
  if (state.hasAccount) return "sign-in";
  if (!isPendingFresh(state.pending, now)) return "no-account";
  return state.memberNumberTaken ? "member-number-taken" : "finish-registration";
}

/** Why a used link can't create an account; each maps to a message on the register page. */
export type RegistrationBlock = "no-registration" | "member-number-taken";

/**
 * Whether using a valid link may sign this address in, creating the account if needed.
 * Returns null when it may, or the reason it may not.
 */
export function linkUseBlock(state: EmailAccountState, now: Date): RegistrationBlock | null {
  if (state.hasAccount) return null;
  if (!isPendingFresh(state.pending, now)) return "no-registration";
  return state.memberNumberTaken ? "member-number-taken" : null;
}

export const REGISTRATION_BLOCK_MESSAGES: Record<RegistrationBlock, string> = {
  "no-registration":
    "That link has expired or there's no registration waiting for this email. Please register again.",
  "member-number-taken":
    "That member number is already registered to another account. If it's yours, ask your district's TLI administrator to help.",
};

export function isRegistrationBlock(value: string | null | undefined): value is RegistrationBlock {
  return !!value && Object.hasOwn(REGISTRATION_BLOCK_MESSAGES, value);
}

type LinkEmail = { subject: string; text: string; html: string };

const LINK_EMAIL_FOOTER = [
  `You're getting this email because someone entered this address on the ${EMAIL_BRAND} sign-in or registration page.`,
];

/**
 * The email for each kind. `url` is the sign-in link from Auth.js (unused for kinds that must not
 * sign anyone in); `siteUrl` is the app's origin. No user-entered text goes into these emails.
 */
export function buildLinkEmail(kind: LinkEmailKind, url: string, siteUrl: string): LinkEmail {
  const registerUrl = `${siteUrl.replace(/\/+$/, "")}/register`;
  const expiry = "The link works once and expires in 24 hours.";
  // Backlog 9.1: first-time members expect a password, and links opened inside WhatsApp or a mail
  // app's own browser can lose the sign-in.
  const howItWorks =
    "There's no password: the link signs you in. If it opens inside WhatsApp or your email app, choose to open it in your browser (Chrome or Safari) so you stay signed in.";
  const ignore = "If you didn't ask for this, you can ignore this email.";

  switch (kind) {
    case "sign-in":
      return email(
        "Sign in to TLI Training",
        ["Use the link below to sign in to TLI Training."],
        { label: "Sign in", href: url },
        [expiry, howItWorks, ignore],
      );
    case "finish-registration":
      return email(
        "Confirm your TLI Training account",
        [
          "Use the link below to confirm your email address and finish creating your TLI Training account.",
        ],
        { label: "Confirm and sign in", href: url },
        [
          expiry,
          howItWorks,
          "If you didn't register, ignore this email and no account will be created.",
        ],
      );
    case "member-number-taken":
      return email(
        "Your TLI Training registration",
        [
          "Someone tried to register for TLI Training with this email address, but the member number they gave is already registered to another account, so no account was created.",
          "If that member number is yours, ask your district's TLI administrator to help.",
          ignore,
        ],
        null,
        [],
      );
    case "no-account":
      return email(
        "Signing in to TLI Training",
        [
          "Someone asked to sign in to TLI Training with this email address, but there's no account for it yet. To create one, register using the link below.",
          `You'll need your Toastmasters member number. It's on your profile at ${MEMBER_PROFILE_URL} once you sign in there.`,
        ],
        { label: "Register", href: registerUrl },
        [ignore],
      );
  }
}

function email(
  subject: string,
  paragraphs: string[],
  button: EmailLink | null,
  after: string[],
): LinkEmail {
  return {
    subject,
    ...renderEmail({ heading: subject, paragraphs, button, after, footer: LINK_EMAIL_FOOTER }),
  };
}
