"use client";

import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ExternalButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { OFFICER_ROLES } from "@/lib/constants";
import {
  formatReportDate,
  type Pagination,
  REPORT_STATUSES,
  type ReportRow,
  reportQueryString,
} from "@/lib/reports";

type CourseOption = { id: string; title: string };
type RoundOption = { id: string; label: string };

type ReportFilterState = {
  roundId: string;
  courseId: string;
  district: string;
  clubNumber: string;
  officerRole: string;
  status: string;
};

type ReportResponse = { rows: ReportRow[]; pagination: Pagination };

const EMPTY_REPORT_FILTERS: ReportFilterState = {
  roundId: "",
  courseId: "",
  district: "",
  clubNumber: "",
  officerRole: "",
  status: "",
};

const STATUS_LABELS: Record<(typeof REPORT_STATUSES)[number], string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
};

const selectClassName =
  "min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm";

function reportQuery(filters: ReportFilterState, extra: Record<string, string | number> = {}) {
  return reportQueryString(
    Object.fromEntries(Object.entries(filters).filter(([, value]) => value.trim())),
    extra,
  );
}

function ResetProgressDialog({
  row,
  onClose,
  onReset,
}: {
  row: ReportRow | null;
  onClose: () => void;
  onReset: () => void;
}) {
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reset() {
    if (!row) return;
    setResetting(true);
    setError(null);
    try {
      const params = new URLSearchParams({ userId: row.userId, courseId: row.courseId });
      const response = await fetch(`/api/admin/reports?${params.toString()}`, {
        method: "DELETE",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Unable to reset progress.");
        return;
      }
      onReset();
    } catch {
      setError("Unable to reset progress.");
    } finally {
      setResetting(false);
    }
  }

  return (
    <Dialog
      open={row !== null}
      onOpenChange={(open) => {
        if (!open && !resetting) {
          setError(null);
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset progress?</DialogTitle>
          <DialogDescription>
            {row ? (
              <>
                This clears <span className="font-medium text-foreground">{row.name}</span>'s
                progress in <span className="font-medium text-foreground">{row.courseTitle}</span>:
                watched lessons, the attestation and their place in the course. They'll start the
                course from the beginning.
                {row.timesCompleted > 0
                  ? ` Their ${row.timesCompleted} completion${row.timesCompleted === 1 ? "" : "s"} on record and certificate${row.timesCompleted === 1 ? "" : "s"} are kept.`
                  : ""}{" "}
                The reset is recorded in the audit log under your name.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={resetting}
            onClick={() => {
              setError(null);
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="min-h-11"
            disabled={resetting}
            onClick={reset}
          >
            {resetting ? "Resetting..." : "Reset progress"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReportPager({
  pagination,
  loading,
  onPage,
}: {
  pagination: Pagination;
  loading: boolean;
  onPage: (page: number) => void;
}) {
  return (
    <nav
      aria-label="Report pages"
      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {pagination.total === 0
          ? "No enrolments match these filters."
          : `Showing ${pagination.from}–${pagination.to} of ${pagination.total} enrolment${pagination.total === 1 ? "" : "s"}`}
      </p>
      {pagination.pageCount > 1 ? (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={loading || pagination.page <= 1}
            onClick={() => onPage(pagination.page - 1)}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {pagination.page} of {pagination.pageCount}
          </span>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={loading || pagination.page >= pagination.pageCount}
            onClick={() => onPage(pagination.page + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </nav>
  );
}

/** "Completed in Round 1": a completion's training round, if it fell in one. */
function CompletedRound({ row }: { row: ReportRow }) {
  if (!row.completedRound) return null;
  return <span className="block text-xs text-muted-foreground">{row.completedRound}</span>;
}

/** Marks a club and role taken from the completion rather than today's profile. */
function AtCompletion({ row }: { row: ReportRow }) {
  if (!row.fromCompletion) return null;
  return <span className="block text-xs text-muted-foreground">When completed</span>;
}

export function ReportsAdmin({
  courses,
  rounds = [],
  timeZone = "UTC",
}: {
  courses: CourseOption[];
  /** Training rounds for the round filter, newest first. */
  rounds?: RoundOption[];
  /** The district's time zone (TLI_TIME_ZONE), for writing dates. */
  timeZone?: string;
}) {
  const formatDate = (value: string | null) => formatReportDate(value, timeZone);
  const [draft, setDraft] = useState<ReportFilterState>(EMPTY_REPORT_FILTERS);
  const [applied, setApplied] = useState<ReportFilterState>(EMPTY_REPORT_FILTERS);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetRow, setResetRow] = useState<ReportRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadReport(filters: ReportFilterState, page: number) {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/reports?${reportQuery(filters, { page })}`);
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !Array.isArray(data.rows)) {
        setError(
          response.status === 401 || response.status === 403
            ? "You no longer have admin access. Sign in again or ask another admin."
            : "Unable to load the report.",
        );
        return;
      }
      setReport(data);
      setApplied(filters);
      setError(null);
    } catch {
      setError("Unable to load the report.");
    } finally {
      setLoading(false);
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-only on purpose
  useEffect(() => {
    loadReport(EMPTY_REPORT_FILTERS, 1);
  }, []);

  const rows = report?.rows ?? [];
  const pagination = report?.pagination;
  const update = (key: keyof ReportFilterState) => (value: string) =>
    setDraft((current) => ({ ...current, [key]: value }));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
          <CardDescription>
            One row per learner per course they're enrolled in. A round shows only those who
            completed the course during it, with the club and role they completed it under. Exports
            include every matching row, not just this page.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
            onSubmit={(event) => {
              event.preventDefault();
              setNotice(null);
              loadReport(draft, 1);
            }}
          >
            {rounds.length ? (
              <div className="space-y-2">
                <Label htmlFor="report-round">Completed in round</Label>
                <select
                  id="report-round"
                  className={selectClassName}
                  value={draft.roundId}
                  onChange={(event) => update("roundId")(event.target.value)}
                >
                  <option value="">Any time (everyone enrolled)</option>
                  {rounds.map((round) => (
                    <option key={round.id} value={round.id}>
                      {round.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="report-course">Course</Label>
              <select
                id="report-course"
                className={selectClassName}
                value={draft.courseId}
                onChange={(event) => update("courseId")(event.target.value)}
              >
                <option value="">All courses</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="report-status">Status</Label>
              <select
                id="report-status"
                className={selectClassName}
                value={draft.status}
                onChange={(event) => update("status")(event.target.value)}
              >
                <option value="">All</option>
                {REPORT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="report-role">Officer role</Label>
              <select
                id="report-role"
                className={selectClassName}
                value={draft.officerRole}
                onChange={(event) => update("officerRole")(event.target.value)}
              >
                <option value="">All roles</option>
                {OFFICER_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="report-district">District</Label>
              <Input
                id="report-district"
                inputMode="numeric"
                value={draft.district}
                onChange={(event) => update("district")(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="report-club">Club number</Label>
              <Input
                id="report-club"
                inputMode="numeric"
                value={draft.clubNumber}
                onChange={(event) => update("clubNumber")(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2 md:col-span-2 md:flex-row md:items-end lg:col-span-1">
              <Button type="submit" className="min-h-11 w-full md:w-auto" disabled={loading}>
                {loading ? "Loading..." : "Apply filters"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full md:w-auto"
                disabled={loading}
                onClick={() => {
                  setDraft(EMPTY_REPORT_FILTERS);
                  setNotice(null);
                  loadReport(EMPTY_REPORT_FILTERS, 1);
                }}
              >
                Clear
              </Button>
              <ExternalButtonLink
                href={`/api/admin/reports?${reportQuery(applied, { format: "csv" })}`}
                variant="outline"
                className="w-full md:w-auto"
              >
                Export CSV
              </ExternalButtonLink>
            </div>
          </form>
        </CardContent>
      </Card>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}

      {!report && loading ? (
        <p className="text-sm text-muted-foreground">Loading report...</p>
      ) : null}

      {pagination ? (
        <ReportPager
          pagination={pagination}
          loading={loading}
          onPage={(page) => loadReport(applied, page)}
        />
      ) : null}

      <div className="space-y-3 md:hidden">
        {rows.map((row) => (
          <Card key={row.progressId}>
            <CardHeader>
              <CardTitle className="text-base">{row.name}</CardTitle>
              <CardDescription>
                #{row.memberNumber} · {row.courseTitle}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={row.status === "COMPLETED" ? "default" : "secondary"}>
                  {row.statusLabel}
                </Badge>
                <span>{row.percent}% watched</span>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="text-muted-foreground">Club</dt>
                <dd>{row.clubNumber ? `${row.clubNumber} ${row.clubName}`.trim() : "—"}</dd>
                <dt className="text-muted-foreground">District</dt>
                <dd>{row.district || "—"}</dd>
                <dt className="text-muted-foreground">Role</dt>
                <dd>
                  {row.officerRole || "—"}
                  <AtCompletion row={row} />
                </dd>
                <dt className="text-muted-foreground">Last activity</dt>
                <dd>{formatDate(row.lastActivity)}</dd>
                <dt className="text-muted-foreground">Completed</dt>
                <dd>
                  {formatDate(row.completedAt)}
                  <CompletedRound row={row} />
                </dd>
                <dt className="text-muted-foreground">Times completed</dt>
                <dd>{row.timesCompleted}</dd>
              </dl>
              <Button
                type="button"
                variant="destructive"
                className="min-h-11 w-full"
                onClick={() => setResetRow(row)}
              >
                Reset progress
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      {rows.length > 0 ? (
        <div className="hidden overflow-x-auto rounded-lg border [contain:inline-size] md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Course</TableHead>
                <TableHead>Club</TableHead>
                <TableHead>District</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Progress</TableHead>
                <TableHead>Last activity</TableHead>
                <TableHead>Completed</TableHead>
                <TableHead className="text-right">Times completed</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.progressId}>
                  <TableCell>
                    <p className="font-medium">{row.name}</p>
                    <p className="text-xs text-muted-foreground">#{row.memberNumber}</p>
                  </TableCell>
                  <TableCell className="min-w-[10rem] max-w-[16rem] whitespace-normal">
                    {row.courseTitle}
                  </TableCell>
                  <TableCell>{row.clubNumber || "—"}</TableCell>
                  <TableCell>{row.district || "—"}</TableCell>
                  <TableCell className="whitespace-normal">
                    {row.officerRole || "—"}
                    <AtCompletion row={row} />
                  </TableCell>
                  <TableCell>{row.statusLabel}</TableCell>
                  <TableCell className="text-right tabular-nums">{row.percent}%</TableCell>
                  <TableCell>{formatDate(row.lastActivity)}</TableCell>
                  <TableCell>
                    {formatDate(row.completedAt)}
                    <CompletedRound row={row} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.timesCompleted}</TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      aria-label={`Reset ${row.name}'s progress in ${row.courseTitle}`}
                      onClick={() => setResetRow(row)}
                    >
                      Reset
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}

      {pagination && pagination.pageCount > 1 ? (
        <ReportPager
          pagination={pagination}
          loading={loading}
          onPage={(page) => loadReport(applied, page)}
        />
      ) : null}

      <ResetProgressDialog
        row={resetRow}
        onClose={() => setResetRow(null)}
        onReset={() => {
          if (resetRow) {
            setNotice(`Reset ${resetRow.name}'s progress in ${resetRow.courseTitle}.`);
          }
          setResetRow(null);
          loadReport(applied, pagination?.page ?? 1);
        }}
      />
    </div>
  );
}
