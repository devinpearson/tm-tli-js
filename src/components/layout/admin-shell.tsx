import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarRange,
  History,
  LayoutDashboard,
  Upload,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";

import { SiteFooter } from "@/components/layout/site-footer";
import { ThemeToggle } from "@/components/theme/theme-toggle";

import { cn } from "@/lib/utils";

const links = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/courses", label: "Courses", icon: BookOpen },
  { href: "/admin/users", label: "Users", icon: Users },
  { href: "/admin/reports", label: "Reports", icon: BarChart3 },
  { href: "/admin/clubs", label: "Clubs", icon: Building2 },
  { href: "/admin/leaders", label: "District leaders", icon: UserCheck },
  { href: "/admin/rounds", label: "Training rounds", icon: CalendarRange },
  { href: "/admin/uploads", label: "Uploads", icon: Upload },
  { href: "/admin/audit", label: "Audit log", icon: History },
];

export function AdminShell({
  children,
  pathname,
  title,
}: {
  children: React.ReactNode;
  pathname: string;
  title?: string;
}) {
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <div>
            <p className="text-xs text-muted-foreground">Admin</p>
            <h1 className="text-base font-semibold md:text-lg">{title ?? "Administration"}</h1>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link href="/dashboard" className="text-sm font-medium text-primary">
              Learner view
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 md:grid-cols-[220px_1fr]">
        <nav className="flex gap-2 overflow-x-auto pb-2 md:flex-col md:overflow-visible md:pb-0">
          {links.map(({ href, label, icon: Icon }) => {
            const active = href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-4" />
                {label}
              </Link>
            );
          })}
        </nav>
        {/* min-w-0: a grid column defaults to its content's width, so a wide table would push the
            whole page past the screen instead of scrolling inside its own container. */}
        <main className="min-w-0">{children}</main>
      </div>
      <SiteFooter />
    </div>
  );
}
