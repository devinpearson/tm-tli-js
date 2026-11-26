/**
 * Rules for the Markdown that admins write in reading lessons and quiz introductions
 * (rendered by src/components/course/markdown-body.tsx with react-markdown, raw HTML skipped):
 *
 * - links: a path on this site, an https:// link, a mailto: address or a #fragment;
 *   https:// links open in a new tab with rel="noopener noreferrer";
 * - images: a path on this site or an https:// link (see src/lib/safe-url.ts);
 * - anything else (javascript:, data:, http:, relative paths) is dropped: the link text stays,
 *   without a link; an image is not shown.
 */
import { isSafeUrl } from "@/lib/safe-url";

const MAILTO = /^mailto:[^\s\\<>"]+@[^\s\\<>"]+$/i;
const FRAGMENT = /^#[\w-]*$/;

export function safeMarkdownHref(url: string): string | null {
  const value = url.trim();
  if (FRAGMENT.test(value) || MAILTO.test(value) || isSafeUrl(value)) return value;
  return null;
}

export function safeMarkdownImageSrc(url: string): string | null {
  const value = url.trim();
  return isSafeUrl(value) ? value : null;
}

/** True for a link that leaves the site (opened in a new tab). */
export function isExternalHref(href: string): boolean {
  return /^https:\/\//i.test(href);
}
