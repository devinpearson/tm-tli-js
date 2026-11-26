import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAdmin } from "@/lib/admin";
import { auditActionLabel, listAuditEntries } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { parsePage } from "@/lib/reports";
import { getTimeZone } from "@/lib/training-rounds";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const query = await searchParams;
  const { entries, pagination } = await listAuditEntries(parsePage(first(query.page)));
  const timeZone = getTimeZone();
  const dateFormat = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Audit log</h2>
        <p className="mt-1 text-muted-foreground">
          What admins changed: progress resets, role changes, deleted courses and modules, and
          uploaded or deleted files, newest first. Times are in {timeZone}.
        </p>
      </div>

      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Showing {pagination.from}–{pagination.to} of {pagination.total}
          </p>

          <div className="space-y-3 md:hidden">
            {entries.map((entry) => (
              <Card key={entry.id}>
                <CardHeader>
                  <CardTitle className="text-base">{auditActionLabel(entry.action)}</CardTitle>
                  <CardDescription>
                    {dateFormat.format(entry.createdAt)} · {entry.actorName}
                  </CardDescription>
                </CardHeader>
                <CardContent className="text-sm break-words">{entry.summary}</CardContent>
              </Card>
            ))}
          </div>

          <div className="hidden overflow-x-auto rounded-lg border [contain:inline-size] md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead>What</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="align-top">
                      <time dateTime={entry.createdAt.toISOString()}>
                        {dateFormat.format(entry.createdAt)}
                      </time>
                    </TableCell>
                    <TableCell className="align-top">
                      <Badge variant="secondary">{auditActionLabel(entry.action)}</Badge>
                    </TableCell>
                    <TableCell className="align-top whitespace-normal">{entry.actorName}</TableCell>
                    <TableCell className="min-w-[20rem] align-top whitespace-normal">
                      {entry.summary}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {pagination.pageCount > 1 ? (
            <nav aria-label="Audit log pages" className="flex items-center gap-2">
              {pagination.page > 1 ? (
                <ButtonLink href={`/admin/audit?page=${pagination.page - 1}`} variant="outline">
                  Newer
                </ButtonLink>
              ) : null}
              <span className="text-sm text-muted-foreground">
                Page {pagination.page} of {pagination.pageCount}
              </span>
              {pagination.page < pagination.pageCount ? (
                <ButtonLink href={`/admin/audit?page=${pagination.page + 1}`} variant="outline">
                  Older
                </ButtonLink>
              ) : null}
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
