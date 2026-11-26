/**
 * Admin-entered links (module and lesson downloads, local video files) are rendered as `href`
 * and `src`, so only two shapes are allowed:
 *
 * - a path on this site: starts with a single "/" (not "//", which is another host);
 * - an absolute `https://` URL.
 *
 * Everything else is refused: `javascript:`, `data:`, plain `http://`, and relative paths.
 */

/** What to tell an admin whose link was refused, e.g. `safeUrlError("File URL")`. */
export function safeUrlError(fieldLabel: string): string {
  return `${fieldLabel} must be a path on this site starting with / (not //) or a full https:// link`;
}

// Browsers drop tabs and newlines inside URLs and read "\" as "/", so "/\evil.example" or
// "/\t/evil.example" would leave the site. Refuse anything that isn't a plain printable URL.
const UNSAFE_CHARACTERS = /[\s\\\p{Cc}]/u;

export function isSafeUrl(value: string): boolean {
  if (!value || UNSAFE_CHARACTERS.test(value)) return false;

  if (value.startsWith("/")) {
    return !value.startsWith("//");
  }

  if (!/^https:\/\//i.test(value)) return false;

  try {
    const url = new URL(value);
    // Credentials in a link ("https://bank.example@evil.example") only serve to mislead.
    return url.protocol === "https:" && url.hostname !== "" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** An optional link field: blank means "no link", anything else has to be a safe URL. */
export function isBlankOrSafeUrl(value: string | null | undefined): boolean {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" || isSafeUrl(trimmed);
}
