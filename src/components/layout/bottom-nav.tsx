"use client";

import { Award, BookOpen, Home, User, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

type Item = {
  href: string;
  label: string;
  /** Shown instead of `label` when five items share the bar (the full label stays the name). */
  short?: string;
  icon: typeof Home;
};

const items: Item[] = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/courses", label: "Courses", icon: BookOpen },
  // "Certificates" was cut to "Certifi…" beside a fifth item at 375px (backlog 7.9).
  { href: "/certificates", label: "Certificates", short: "Certs", icon: Award },
  { href: "/profile", label: "Profile", icon: User },
];

/** `leaderLabel` adds a fifth item ("My area", "Division", "Leader") for people with leader access. */
export function BottomNav({ leaderLabel = null }: { leaderLabel?: string | null }) {
  const pathname = usePathname();
  const links: Item[] = leaderLabel
    ? [...items.slice(0, 3), { href: "/leader", label: leaderLabel, icon: Users }, items[3]]
    : items;
  const crowded = links.length === 5;

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 backdrop-blur md:hidden pb-[env(safe-area-inset-bottom)]">
      <div
        className={cn("mx-auto grid max-w-lg", links.length === 5 ? "grid-cols-5" : "grid-cols-4")}
      >
        {links.map(({ href, label, short, icon: Icon }) => {
          const shown = crowded && short ? short : label;
          const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(href));
          return (
            <Link
              key={href}
              href={href}
              aria-label={shown === label ? undefined : label}
              className={cn(
                "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-1 text-xs font-medium transition-colors",
                // Five items at 375px leave ~75px each: a touch smaller so labels fit.
                crowded && "text-[11px]",
                active ? "text-primary" : "text-muted-foreground",
              )}
            >
              <Icon className="size-5" />
              <span className="max-w-full truncate">{shown}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
