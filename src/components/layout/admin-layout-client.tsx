"use client";

import { usePathname } from "next/navigation";

import { AdminShell } from "@/components/layout/admin-shell";

export function AdminLayoutClient({
  children,
  title,
}: {
  children: React.ReactNode;
  title?: string;
}) {
  const pathname = usePathname();
  return (
    <AdminShell pathname={pathname} title={title}>
      {children}
    </AdminShell>
  );
}
