import Link from "next/link";

import { CopyText } from "@/components/admin/copy-text";
import { ExternalButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type AreaSummary,
  type AreaSummaryRow,
  areaDirectorCell,
  followUpCell,
  visitsCell,
} from "@/lib/council-summary";

/**
 * "By area" on the leader page (backlog 9.3): the Division Director's council summary, one row per
 * area and a total, with "Copy for council" (tab-separated, for a spreadsheet or slide table) and a
 * CSV of the same.
 */
export function AreaSummaryTable({
  summary,
  areaHref,
  currentArea,
  showVisits,
  timeZone,
  copyText,
  csvHref,
}: {
  summary: AreaSummary;
  /** The leader page filtered to one area. */
  areaHref: (key: string) => string;
  currentArea: string;
  showVisits: boolean;
  timeZone: string;
  copyText: string;
  csvHref: string;
}) {
  const cells = (row: AreaSummaryRow) => (
    <>
      <TableCell className="whitespace-normal">{areaDirectorCell(row)}</TableCell>
      <TableCell className="tabular-nums">{row.clubs}</TableCell>
      <TableCell className="tabular-nums">{row.atGoal}</TableCell>
      <TableCell className="tabular-nums">{row.noOfficers}</TableCell>
      {showVisits ? <TableCell className="tabular-nums">{visitsCell(row)}</TableCell> : null}
      <TableCell>{followUpCell(row.lastFollowUp, timeZone)}</TableCell>
    </>
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h3>By area</h3>
        </CardTitle>
        <CardDescription>
          For council: each area's Area Director, goal 9, clubs with no officers on TLI, club visits
          against the 75% Distinguished Area needs, and the latest reminder, note or visit on its
          clubs.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto">
          <Table>
            <caption className="sr-only">
              Each area's Area Director, clubs, clubs at the goal, clubs with no officers on TLI,
              visits and latest follow-up, with a total
            </caption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Area</TableHead>
                <TableHead scope="col">Area Director</TableHead>
                <TableHead scope="col">Clubs</TableHead>
                <TableHead scope="col">At goal 9</TableHead>
                <TableHead scope="col">No officers on TLI</TableHead>
                {showVisits ? <TableHead scope="col">Visited</TableHead> : null}
                <TableHead scope="col">Last follow-up</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.rows.map((row) => (
                <TableRow key={row.key}>
                  <TableHead scope="row" className="font-normal">
                    <Link
                      href={areaHref(row.key)}
                      className="font-medium text-primary"
                      aria-current={currentArea === row.key ? "true" : undefined}
                    >
                      Area {row.key}
                    </Link>
                  </TableHead>
                  {cells(row)}
                </TableRow>
              ))}
              {summary.rows.length > 1 ? (
                <TableRow className="font-medium">
                  <TableHead scope="row">Total</TableHead>
                  {cells(summary.total)}
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
        <div className="flex flex-col gap-2 md:flex-row md:items-start">
          <CopyText
            items={[
              {
                label: "Copy for council",
                text: copyText,
                copied: "Copied. Paste it into a spreadsheet or a slide table.",
              },
            ]}
          />
          <ExternalButtonLink href={csvHref} variant="outline" className="w-full md:w-auto">
            Download this table (CSV)
          </ExternalButtonLink>
        </div>
      </CardContent>
    </Card>
  );
}
