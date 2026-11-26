import { Award, BookOpen, Home, Shield, User } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

const learnerLinks = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/courses", label: "Courses", icon: BookOpen },
  { href: "/certificates", label: "Certificates", icon: Award },
  { href: "/profile", label: "Profile", icon: User },
];

export function SidebarNav({ pathname, isAdmin }: { pathname: string; isAdmin: boolean }) {
  return (
    <nav className="hidden md:flex md:w-64 md:flex-col md:border-r md:bg-muted/30 md:px-4 md:py-6">
      <div className="mb-8 px-2">
        <p className="text-lg font-semibold">TLI Training</p>
        <p className="text-sm text-muted-foreground">Toastmasters Leadership Institute</p>
      </div>
      <div className="space-y-1">
        {learnerLinks.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(href));
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          );
        })}
        {isAdmin ? (
          <Link
            href="/admin"
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
              pathname.startsWith("/admin")
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Shield className="size-4" />
            Admin
          </Link>
        ) : null}
      </div>
    </nav>
  );
}
