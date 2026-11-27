import { LearnerShell } from "@/components/layout/learner-shell";
import { auth } from "@/lib/auth";
import { leaderNavLabel, loadLeaderScopes } from "@/lib/leader-scopes";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // The leader item shows only for people with leader access, read from the database (not the
  // session) so granting or removing it shows on their next page load.
  const userId = (await auth())?.user?.id;
  const leaderNav = userId ? leaderNavLabel(await loadLeaderScopes(userId)) : null;
  return <LearnerShell leaderNav={leaderNav}>{children}</LearnerShell>;
}
