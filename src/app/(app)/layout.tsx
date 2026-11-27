import { LearnerShell } from "@/components/layout/learner-shell";
import { auth } from "@/lib/auth";
import { leaderNavLabel, loadLeaderScopes } from "@/lib/leader-scopes";
import { loadCanViewClub } from "@/lib/my-club";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // The leader and "My club" items show only for people with leader access or a club officer
  // role, read from the database (not the session) so changes show on their next page load.
  const userId = (await auth())?.user?.id;
  const [leaderNav, clubNav] = userId
    ? await Promise.all([loadLeaderScopes(userId).then(leaderNavLabel), loadCanViewClub(userId)])
    : [null, false];
  return (
    <LearnerShell leaderNav={leaderNav} clubNav={clubNav}>
      {children}
    </LearnerShell>
  );
}
