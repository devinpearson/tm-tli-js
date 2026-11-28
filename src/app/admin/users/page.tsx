import Link from "next/link";
import { redirect } from "next/navigation";

import { UserChecksPanel } from "@/components/admin/user-checks-panel";
import { UserRoleControl } from "@/components/admin/user-role-control";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DEMOTION_BLOCK_MESSAGES,
  demotionBlock,
  isAdminEmail,
  parseAdminEmails,
  requireAdmin,
} from "@/lib/admin";
import { auth } from "@/lib/auth";
import { OFFICER_ROLES } from "@/lib/constants";
import { formatOfficerRoles } from "@/lib/officer-roles";
import { prisma } from "@/lib/prisma";
import { getTimeZone } from "@/lib/training-rounds";
import {
  type AdminUserListItem,
  clubLabel,
  hasUserFilters,
  listUsersForAdmin,
  NO_OFFICER_ROLE,
  parseUserListQuery,
  placeLabel,
  USER_SORT_LABELS,
  USER_SORTS,
  userListQueryString,
} from "@/lib/user-admin";
import { loadUserChecks } from "@/lib/user-checks";

const SELECT_CLASS =
  "min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm";

function usersHref(query: string) {
  return query ? `/admin/users?${query}` : "/admin/users";
}

/**
 * The users list: searched, filtered, sorted and paged in the database (src/lib/user-admin.ts),
 * with the filters in the URL so a view can be linked. Names open the person's page.
 */
export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const params = await searchParams;
  const query = parseUserListQuery(params);
  // After deleting an account from a user's page (backlog 8.6).
  const deleted = params.deleted === "1";
  const [{ users, pagination }, adminCount, checks] = await Promise.all([
    listUsersForAdmin(query),
    prisma.user.count({ where: { role: "ADMIN" } }),
    loadUserChecks(),
  ]);
  const adminEmails = parseAdminEmails();
  const timeZone = getTimeZone();
  const dayFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone });
  const filtered = hasUserFilters(query);

  const rowInfo = (user: AdminUserListItem) => {
    const listedInAdminEmails = isAdminEmail(user.email, adminEmails);
    const block = demotionBlock({ role: user.role, listedInAdminEmails, adminCount });
    return {
      listedInAdminEmails,
      demotionBlockMessage: block ? DEMOTION_BLOCK_MESSAGES[block] : null,
      club: clubLabel(user) ?? "No club",
      lastActivity: user.lastActivityAt ? dayFormat.format(user.lastActivityAt) : "No activity",
      leader: user._count.leaderScopes > 0,
      possibleDuplicate: checks.flagged.duplicate.has(user.id),
      sharedOffice: checks.flagged.sharedOffice.has(user.id),
    };
  };

  // Backlog 7.8: see the panel above the list for what to do about each.
  const flagBadges = (info: ReturnType<typeof rowInfo>) => (
    <>
      {info.possibleDuplicate ? <Badge variant="destructive">Possible duplicate</Badge> : null}
      {info.sharedOffice ? <Badge variant="outline">Shares an office</Badge> : null}
    </>
  );

  const badges = (user: AdminUserListItem, info: ReturnType<typeof rowInfo>) => (
    <>
      {info.listedInAdminEmails ? (
        <Badge variant="outline" title="Listed in ADMIN_EMAILS: made an admin at every sign-in">
          ADMIN_EMAILS
        </Badge>
      ) : null}
      {info.leader ? <Badge variant="secondary">Leader access</Badge> : null}
      {user.role === "ADMIN" ? <Badge>Admin</Badge> : null}
      {flagBadges(info)}
    </>
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Users</h2>
        <p className="mt-1 text-muted-foreground">
          Find anyone by name, email, member number or club. Open a person to see their training,
          correct their club or officer role, give them Area or Division Director access, merge a
          duplicate account into theirs, or handle their request for their data.
        </p>
      </div>

      {deleted ? (
        <p role="status" className="rounded-lg border p-3 text-sm font-medium">
          The account was deleted. The audit log records it in your name.
        </p>
      ) : null}

      <UserChecksPanel duplicates={checks.duplicates} sharedOffices={checks.sharedOffices} />

      <form
        method="get"
        action="/admin/users"
        aria-label="Search users"
        className="space-y-4 rounded-lg border p-4"
      >
        <div className="space-y-2">
          <Label htmlFor="users-q">Search</Label>
          <Input
            id="users-q"
            name="q"
            type="search"
            defaultValue={query.q}
            placeholder="Name, email, member number, club name or number"
            maxLength={100}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <Label htmlFor="users-role">Access</Label>
            <select id="users-role" name="role" defaultValue={query.role} className={SELECT_CLASS}>
              <option value="">Anyone</option>
              <option value="ADMIN">Admins</option>
              <option value="LEARNER">Learners</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="users-officer-role">Officer role</Label>
            <select
              id="users-officer-role"
              name="officerRole"
              defaultValue={query.officerRole}
              className={SELECT_CLASS}
            >
              <option value="">Any role</option>
              {OFFICER_ROLES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
              <option value={NO_OFFICER_ROLE}>No role given</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="users-club">Club number</Label>
            <Input
              id="users-club"
              name="club"
              inputMode="numeric"
              defaultValue={query.club}
              placeholder="9682"
              maxLength={20}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="users-sort">Sort</Label>
            <select id="users-sort" name="sort" defaultValue={query.sort} className={SELECT_CLASS}>
              {USER_SORTS.map((sort) => (
                <option key={sort} value={sort}>
                  {USER_SORT_LABELS[sort]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="users-district">District</Label>
            <Input
              id="users-district"
              name="district"
              defaultValue={query.district}
              placeholder="74"
              maxLength={10}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="users-division">Division</Label>
            <Input
              id="users-division"
              name="division"
              defaultValue={query.division}
              placeholder="D"
              maxLength={10}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="users-area">Area</Label>
            <Input
              id="users-area"
              name="area"
              defaultValue={query.area}
              placeholder="01"
              maxLength={10}
            />
          </div>
          <div className="flex items-end">
            <label className="flex min-h-11 items-center gap-2 text-sm" htmlFor="users-leader">
              <input
                id="users-leader"
                type="checkbox"
                name="leader"
                value="1"
                defaultChecked={query.leader}
                className="size-4"
              />
              Has leader access
            </label>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="min-h-11">
            Search
          </Button>
          {filtered || query.sort !== "name" ? (
            <ButtonLink href="/admin/users" variant="outline">
              Clear
            </ButtonLink>
          ) : null}
        </div>
      </form>

      <p className="text-sm text-muted-foreground">
        A role change takes effect on the person's next request. Emails listed in the server's
        ADMIN_EMAILS setting are made admins every time they sign in, so they can only be changed
        there.
      </p>

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {pagination.total === 0
          ? filtered
            ? "Nobody matches these filters."
            : "Nobody has registered yet."
          : `Showing ${pagination.from}–${pagination.to} of ${pagination.total} ${pagination.total === 1 ? "person" : "people"}`}
      </p>

      {users.length > 0 ? (
        <>
          <ul className="space-y-3 md:hidden" aria-label="Users">
            {users.map((user) => {
              const info = rowInfo(user);
              return (
                <li key={user.id}>
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">
                        <Link href={`/admin/users/${user.id}`} className="hover:underline">
                          {user.name}
                        </Link>
                      </CardTitle>
                      <CardDescription className="break-words">
                        #{user.memberNumber} · {user.email}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm">
                      <p className="break-words">
                        {[info.club, placeLabel(user)].filter(Boolean).join(" · ")}
                      </p>
                      <p>
                        {formatOfficerRoles(user) || "No role given"} · Last active{" "}
                        {info.lastActivity}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">{badges(user, info)}</div>
                      <UserRoleControl
                        userId={user.id}
                        userName={user.name}
                        role={user.role}
                        demotionBlockMessage={info.demotionBlockMessage}
                        triggerClassName="w-full max-w-[180px]"
                      />
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>

          <div className="hidden overflow-x-auto md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Member #</TableHead>
                  <TableHead>Club</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Last active</TableHead>
                  <TableHead>Access</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => {
                  const info = rowInfo(user);
                  return (
                    <TableRow key={user.id}>
                      <TableCell className="align-top">
                        <p className="font-medium">
                          <Link href={`/admin/users/${user.id}`} className="hover:underline">
                            {user.name}
                          </Link>
                        </p>
                        <p className="text-xs text-muted-foreground">{user.email}</p>
                      </TableCell>
                      <TableCell className="align-top">{user.memberNumber}</TableCell>
                      <TableCell className="max-w-[16rem] align-top whitespace-normal">
                        <p>{info.club}</p>
                        {placeLabel(user) ? (
                          <p className="text-xs text-muted-foreground">{placeLabel(user)}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="align-top whitespace-normal">
                        {formatOfficerRoles(user) || "—"}
                      </TableCell>
                      <TableCell className="align-top">{info.lastActivity}</TableCell>
                      <TableCell className="align-top whitespace-normal">
                        <div className="space-y-2">
                          {info.listedInAdminEmails ||
                          info.leader ||
                          info.possibleDuplicate ||
                          info.sharedOffice ? (
                            <div className="flex flex-wrap items-center gap-2">
                              {info.listedInAdminEmails ? (
                                <Badge variant="outline">ADMIN_EMAILS</Badge>
                              ) : null}
                              {info.leader ? (
                                <Badge variant="secondary">Leader access</Badge>
                              ) : null}
                              {flagBadges(info)}
                            </div>
                          ) : null}
                          <UserRoleControl
                            userId={user.id}
                            userName={user.name}
                            role={user.role}
                            demotionBlockMessage={info.demotionBlockMessage}
                            triggerClassName="w-[140px]"
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      ) : null}

      {pagination.pageCount > 1 ? (
        <nav aria-label="User pages" className="flex flex-wrap items-center gap-2">
          {pagination.page > 1 ? (
            <ButtonLink
              href={usersHref(userListQueryString(query, { page: pagination.page - 1 }))}
              variant="outline"
            >
              Previous
            </ButtonLink>
          ) : null}
          <span className="text-sm text-muted-foreground">
            Page {pagination.page} of {pagination.pageCount}
          </span>
          {pagination.page < pagination.pageCount ? (
            <ButtonLink
              href={usersHref(userListQueryString(query, { page: pagination.page + 1 }))}
              variant="outline"
            >
              Next
            </ButtonLink>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
