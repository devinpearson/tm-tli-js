import { ChevronRight, Flag } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AccountData } from "@/components/profile/account-data";
import { ProfileForm } from "@/components/profile/profile-form";
import { auth } from "@/lib/auth";
import { canViewClub } from "@/lib/my-club";
import { prisma } from "@/lib/prisma";

export default async function ProfilePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { email: true, clubNumber: true, officerRole: true, additionalOfficerRoles: true },
  });
  if (!user) redirect("/login");

  return (
    <div className="space-y-6">
      {canViewClub(user) ? (
        // Phones have no "My club" in the bottom nav; this and the dashboard card lead there.
        <Link
          href="/club"
          className="flex min-h-11 items-center gap-3 rounded-lg border px-4 py-3 text-sm font-medium transition-colors hover:bg-muted/50"
        >
          <Flag className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="flex-1">My club: see which officers have finished this round</span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      ) : null}
      <ProfileForm />
      <AccountData email={user.email} />
    </div>
  );
}
