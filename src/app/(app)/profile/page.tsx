import { redirect } from "next/navigation";

import { ProfileForm } from "@/components/profile/profile-form";
import { auth } from "@/lib/auth";

export default async function ProfilePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  return <ProfileForm />;
}
