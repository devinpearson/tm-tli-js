/**
 * More than one officer role per person (backlog 6.9). Small clubs double up, so a Club
 * Secretary may also be the Treasurer. `officerRole` stays the main role; `additionalOfficerRoles`
 * holds the others (User, PendingRegistration, and a snapshot on CourseCompletion).
 *
 * Toastmasters counts officer training per office: one person holding two club offices who
 * completes the training fills both offices for Distinguished Club Program goal 9. So everything
 * that counts roles (club status, recommendations, My club, filters) uses all of a person's roles.
 *
 * Pure and client-safe (forms use it); no Prisma here.
 */

import { OFFICER_ROLES } from "@/lib/constants";

/** Most additional roles one person may hold on top of their main role. */
export const MAX_ADDITIONAL_OFFICER_ROLES = 3;

/** Roles that may be added on top of the main one: every officer role except "Other". */
export const ADDITIONAL_ROLE_CHOICES: readonly string[] = OFFICER_ROLES.filter(
  (role) => role !== "Other",
);

const ROLE_ORDER = new Map<string, number>(OFFICER_ROLES.map((role, index) => [role, index]));

export type RoleHolder = {
  officerRole: string | null | undefined;
  additionalOfficerRoles?: readonly string[] | null;
};

/**
 * Every role a person holds, main role first, then the additional ones; trimmed, empty values
 * dropped, each role once (case-insensitive).
 */
export function officerRolesOf(holder: RoleHolder | null | undefined): string[] {
  if (!holder) return [];
  const roles: string[] = [];
  const seen = new Set<string>();
  for (const value of [holder.officerRole, ...(holder.additionalOfficerRoles ?? [])]) {
    const role = value?.trim();
    if (!role || seen.has(role.toLowerCase())) continue;
    seen.add(role.toLowerCase());
    roles.push(role);
  }
  return roles;
}

/** "Club Secretary + Club Treasurer", or "" when no role is given. */
export function formatOfficerRoles(holder: RoleHolder | null | undefined): string {
  return officerRolesOf(holder).join(" + ");
}

/** Whether the person holds `role` as their main or an additional role (case-insensitive). */
export function holdsRole(holder: RoleHolder | null | undefined, role: string): boolean {
  const wanted = role.trim().toLowerCase();
  return officerRolesOf(holder).some((item) => item.toLowerCase() === wanted);
}

/** The checkboxes to offer next to a main role: every additional role choice except it. */
export function additionalRoleChoices(mainRole: string | null | undefined): string[] {
  const main = mainRole?.trim();
  return ADDITIONAL_ROLE_CHOICES.filter((role) => role !== main);
}

export type AdditionalRolesResult = { ok: true; value: string[] } | { ok: false; error: string };

/**
 * Checks the additional roles sent with a main role. Each must be one of ADDITIONAL_ROLE_CHOICES;
 * the main role and repeats are dropped (so changing the main role to a ticked one just works);
 * at most MAX_ADDITIONAL_OFFICER_ROLES; none without a main role. Stored in OFFICER_ROLES order.
 * `undefined` means "not sent" and is the caller's to handle (usually: leave as is).
 */
export function validateAdditionalOfficerRoles(
  mainRole: string | null | undefined,
  values: readonly unknown[],
): AdditionalRolesResult {
  const main = mainRole?.trim() || null;
  const roles = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string" || !ADDITIONAL_ROLE_CHOICES.includes(value.trim())) {
      return { ok: false, error: "Choose additional roles from the list." };
    }
    const role = value.trim();
    if (role !== main) roles.add(role);
  }
  if (roles.size > 0 && !main) {
    return { ok: false, error: "Choose your main officer role before adding others." };
  }
  if (roles.size > MAX_ADDITIONAL_OFFICER_ROLES) {
    return {
      ok: false,
      error: `Choose at most ${MAX_ADDITIONAL_OFFICER_ROLES} additional roles.`,
    };
  }
  const value = [...roles].sort((a, b) => (ROLE_ORDER.get(a) ?? 99) - (ROLE_ORDER.get(b) ?? 99));
  return { ok: true, value };
}

/** The seven club offices (the first seven OFFICER_ROLES); the rest are district roles. */
const CLUB_OFFICES = new Set<string>(OFFICER_ROLES.slice(0, 7));

/**
 * A club officer has to say which club (backlog 9.1): the club is "optional" only for district
 * leaders and "Other". True when any of the person's roles is one of the seven club offices.
 */
export function needsClub(holder: RoleHolder | null | undefined): boolean {
  return officerRolesOf(holder).some((role) => CLUB_OFFICES.has(role));
}

export const CLUB_REQUIRED_MESSAGE =
  "Choose your club: club officers' training counts for their club.";
