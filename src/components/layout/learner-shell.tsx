"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";

import { BottomNav } from "@/components/layout/bottom-nav";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { SiteFooter } from "@/components/layout/site-footer";
import { ThemeToggle } from "@/components/theme/theme-toggle";

export type LeaderNav = { label: string; short: string } | null;

export function LearnerShell({
  children,
  title,
  leaderNav = null,
  clubNav = false,
}: {
  children: React.ReactNode;
  title?: string;
  /** The "My area" / "My division" item, for people with leader access; null hides it. */
  leaderNav?: LeaderNav;
  /** The "My club" sidebar item, for club officers. Phones reach it from the dashboard card. */
  clubNav?: boolean;
}) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const isAdmin = session?.user?.role === "ADMIN";

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <SidebarNav
        pathname={pathname}
        isAdmin={isAdmin}
        leaderLabel={leaderNav?.label ?? null}
        showClub={clubNav}
      />
      <div className="flex min-h-dvh flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
            <div>
              <p className="text-xs text-muted-foreground md:hidden">TLI Training</p>
              {title ? <h1 className="text-base font-semibold md:text-lg">{title}</h1> : null}
            </div>
            <div className="flex items-center gap-3">
              <ThemeToggle />
              {isAdmin ? (
                <Link href="/admin" className="text-sm font-medium text-primary md:hidden">
                  Admin
                </Link>
              ) : null}
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 md:pb-8">{children}</main>
        {/* pb-24 on phones keeps the footer above the fixed bottom nav. */}
        <div className="pb-24 md:pb-0">
          <SiteFooter />
        </div>
        <BottomNav leaderLabel={leaderNav?.short ?? null} />
      </div>
    </div>
  );
}
