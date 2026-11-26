import { redirect } from "next/navigation";

import { AccountData } from "@/components/profile/account-data";
import { ProfileForm } from "@/components/profile/profile-form";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export default async function ProfilePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { email: true },
  });
  if (!user) redirect("/login");

  return (
    <div className="space-y-6">
      <ProfileForm />
      <AccountData email={user.email} />
    </div>
  );
}
