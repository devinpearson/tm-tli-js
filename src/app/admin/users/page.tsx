import { redirect } from "next/navigation";

import { UsersAdmin } from "@/components/admin/admin-panels";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";

export default async function AdminUsersPage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Users</h2>
        <p className="mt-1 text-muted-foreground">
          Promote district leaders to admin while keeping learner access.
        </p>
      </div>
      <UsersAdmin />
    </div>
  );
}
