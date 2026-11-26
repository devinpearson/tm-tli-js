import { notFound } from "next/navigation";

/**
 * Unknown URLs under /admin get the admin section's not-found page (inside the admin shell)
 * instead of the site-wide one. Real admin routes always match before this catch-all.
 */
export default function AdminMissingPage(): never {
  notFound();
}
