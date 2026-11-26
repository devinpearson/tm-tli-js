"use client";

import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExternalButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type UserRow = {
  id: string;
  name: string;
  email: string;
  memberNumber: string;
  clubNumber: string | null;
  district: string | null;
  officerRole: string | null;
  role: "LEARNER" | "ADMIN";
  /** Listed in ADMIN_EMAILS: promoted to admin at every sign-in. */
  listedInAdminEmails: boolean;
  /** Why this admin can't be made a learner, or null when they can (or already are one). */
  demotionBlockMessage: string | null;
};

function RoleControl({
  user,
  saving,
  error,
  onChange,
  triggerClassName,
}: {
  user: UserRow;
  saving: boolean;
  error?: string;
  onChange: (role: UserRow["role"]) => void;
  triggerClassName: string;
}) {
  return (
    <div className="space-y-1">
      <Select
        value={user.role}
        disabled={saving || user.demotionBlockMessage !== null}
        onValueChange={(value) => {
          if ((value === "LEARNER" || value === "ADMIN") && value !== user.role) onChange(value);
        }}
      >
        <SelectTrigger className={triggerClassName} aria-label={`Access for ${user.name}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="LEARNER">Learner</SelectItem>
          <SelectItem value="ADMIN">Admin</SelectItem>
        </SelectContent>
      </Select>
      {user.demotionBlockMessage ? (
        <p className="max-w-xs text-xs text-muted-foreground">{user.demotionBlockMessage}</p>
      ) : null}
      {error ? (
        <p role="alert" className="max-w-xs text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function UsersAdmin() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [roleErrors, setRoleErrors] = useState<Record<string, string>>({});

  async function loadUsers() {
    try {
      const response = await fetch("/api/admin/users");
      const data = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(data)) {
        setLoadError(
          response.status === 401 || response.status === 403
            ? "You no longer have admin access. Sign in again or ask another admin."
            : "Unable to load users.",
        );
        return;
      }
      setUsers(data);
      setLoadError(null);
    } catch {
      setLoadError("Unable to load users.");
    } finally {
      setLoading(false);
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-only on purpose
  useEffect(() => {
    loadUsers();
  }, []);

  async function updateRole(userId: string, role: UserRow["role"]) {
    setSavingId(userId);
    try {
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role }),
      });
      const result = await response.json().catch(() => ({}));
      setRoleErrors(({ [userId]: _previous, ...rest }) =>
        response.ok ? rest : { ...rest, [userId]: result.error ?? "Unable to change the role." },
      );
      // Reload either way: one change can alter what's allowed for other rows (who the last
      // admin is), and a refusal means this list was out of date.
      await loadUsers();
    } catch {
      setRoleErrors((current) => ({ ...current, [userId]: "Unable to change the role." }));
    } finally {
      setSavingId(null);
    }
  }

  if (loading) {
    return <p className="text-sm text-muted-foreground">Loading users...</p>;
  }

  if (loadError && users.length === 0) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {loadError}
      </p>
    );
  }

  const roleBadges = (user: UserRow) => (
    <>
      <Badge variant={user.role === "ADMIN" ? "default" : "secondary"}>
        {user.role === "ADMIN" ? "Admin" : "Learner"}
      </Badge>
      {user.listedInAdminEmails ? (
        <Badge variant="outline" title="Listed in ADMIN_EMAILS: made an admin at every sign-in">
          ADMIN_EMAILS
        </Badge>
      ) : null}
    </>
  );

  return (
    <>
      {loadError ? (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        A role change takes effect on the person's next request. Emails listed in the server's
        ADMIN_EMAILS setting are made admins every time they sign in, so they can only be changed
        there.
      </p>

      <div className="space-y-3 md:hidden">
        {users.map((user) => (
          <Card key={user.id}>
            <CardHeader>
              <CardTitle className="text-base">{user.name}</CardTitle>
              <CardDescription>
                #{user.memberNumber} · {user.email}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>
                {user.clubNumber ? `Club ${user.clubNumber}` : "No club"} ·{" "}
                {user.district ? `District ${user.district}` : "No district"}
              </p>
              <div className="flex flex-wrap items-center gap-2">{roleBadges(user)}</div>
              <RoleControl
                user={user}
                saving={savingId === user.id}
                error={roleErrors[user.id]}
                onChange={(role) => updateRole(user.id, role)}
                triggerClassName="w-full max-w-[180px]"
              />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="hidden overflow-x-auto md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Member #</TableHead>
              <TableHead>Club</TableHead>
              <TableHead>District</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Access</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => (
              <TableRow key={user.id}>
                <TableCell>
                  <div>
                    <p className="font-medium">{user.name}</p>
                    <p className="text-xs text-muted-foreground">{user.email}</p>
                  </div>
                </TableCell>
                <TableCell>{user.memberNumber}</TableCell>
                <TableCell>{user.clubNumber ?? "—"}</TableCell>
                <TableCell>{user.district ?? "—"}</TableCell>
                <TableCell>{user.officerRole ?? "—"}</TableCell>
                <TableCell className="whitespace-normal">
                  <div className="space-y-2">
                    {user.listedInAdminEmails ? (
                      <div className="flex flex-wrap items-center gap-2">{roleBadges(user)}</div>
                    ) : null}
                    <RoleControl
                      user={user}
                      saving={savingId === user.id}
                      error={roleErrors[user.id]}
                      onChange={(role) => updateRole(user.id, role)}
                      triggerClassName="w-[140px]"
                    />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

type CourseOption = { id: string; title: string };

type ReportRow = {
  name: string;
  memberNumber: string;
  email: string;
  clubNumber: string;
  district: string;
  officerRole: string;
  statusLabel: string;
  percent: number;
  lastActivity: string;
  completedAt: string | null;
  courseTitle: string;
};

export function ReportsAdmin({ courses }: { courses: CourseOption[] }) {
  const [filters, setFilters] = useState({
    courseId: courses[0]?.id ?? "",
    district: "",
    clubNumber: "",
    officerRole: "",
    status: "",
  });
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(false);

  async function loadReport() {
    setLoading(true);
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    const response = await fetch(`/api/admin/reports?${params.toString()}`);
    const data = await response.json();
    setRows(data);
    setLoading(false);
  }

  // Load once on mount for the initial filters; later loads are triggered by the filter form.
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-only on purpose
  useEffect(() => {
    if (filters.courseId) {
      loadReport();
    }
  }, []);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>Course</Label>
            <select
              className="min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm"
              value={filters.courseId}
              onChange={(event) => setFilters({ ...filters, courseId: event.target.value })}
            >
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="district">District</Label>
            <Input
              id="district"
              value={filters.district}
              onChange={(event) => setFilters({ ...filters, district: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="clubNumber">Club number</Label>
            <Input
              id="clubNumber"
              value={filters.clubNumber}
              onChange={(event) => setFilters({ ...filters, clubNumber: event.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="status">Status</Label>
            <select
              id="status"
              className="min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm"
              value={filters.status}
              onChange={(event) => setFilters({ ...filters, status: event.target.value })}
            >
              <option value="">All</option>
              <option value="NOT_STARTED">Not started</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="COMPLETED">Completed</option>
            </select>
          </div>
          <div className="flex flex-col gap-2 md:col-span-2 md:flex-row">
            <Button
              type="button"
              className="min-h-11 w-full md:w-auto"
              disabled={loading}
              onClick={loadReport}
            >
              {loading ? "Loading..." : "Apply filters"}
            </Button>
            <ExternalButtonLink
              href={`/api/admin/reports?${new URLSearchParams({
                ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)),
                format: "csv",
              }).toString()}`}
              variant="outline"
              className="w-full md:w-auto"
            >
              Export CSV
            </ExternalButtonLink>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3 md:hidden">
        {rows.map((row) => (
          <Card key={`${row.memberNumber}-${row.email}`}>
            <CardHeader>
              <CardTitle className="text-base">{row.name}</CardTitle>
              <CardDescription>
                #{row.memberNumber} · {row.statusLabel}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p>{row.percent}% complete</p>
              <p>{row.clubNumber ? `Club ${row.clubNumber}` : "No club"}</p>
              <p>{row.district ? `District ${row.district}` : "No district"}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="hidden overflow-x-auto md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Member #</TableHead>
              <TableHead>Club</TableHead>
              <TableHead>District</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Progress</TableHead>
              <TableHead>Completed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={`${row.memberNumber}-${row.email}`}>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.memberNumber}</TableCell>
                <TableCell>{row.clubNumber || "—"}</TableCell>
                <TableCell>{row.district || "—"}</TableCell>
                <TableCell>{row.officerRole || "—"}</TableCell>
                <TableCell>{row.statusLabel}</TableCell>
                <TableCell>{row.percent}%</TableCell>
                <TableCell>
                  {row.completedAt ? new Date(row.completedAt).toLocaleDateString() : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
