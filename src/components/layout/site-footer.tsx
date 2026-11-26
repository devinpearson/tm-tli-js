import Link from "next/link";

const LINKS = [
  { href: "/terms", label: "Terms of Use" },
  { href: "/privacy", label: "Privacy" },
  { href: "/verify", label: "Check a certificate" },
];

/**
 * The footer on every page (learner and admin shells, sign-in pages, landing and legal pages):
 * legal links and who runs the site. Safe in client components: no server-only imports.
 */
export function SiteFooter() {
  return (
    <footer className="mt-auto border-t px-4 py-6 text-xs text-muted-foreground print:hidden">
      <div className="mx-auto flex max-w-5xl flex-col items-center gap-3 text-center">
        <nav aria-label="Site information">
          <ul className="flex flex-wrap justify-center gap-x-4 gap-y-2">
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="inline-flex min-h-6 items-center underline underline-offset-2 hover:text-foreground"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className="max-w-prose leading-relaxed">
          TLI Training is run by the district for its members. It is not an official Toastmasters
          International site. &ldquo;Toastmasters International&rdquo; and
          &ldquo;Toastmasters&rdquo; are trademarks of Toastmasters International.
        </p>
      </div>
    </footer>
  );
}
