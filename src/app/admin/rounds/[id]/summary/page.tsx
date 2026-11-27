import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PrintButton } from "@/components/certificates/print-button";
import { ExternalButtonLink } from "@/components/ui/button-link";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buildRoundSummary, loadRoundResult, type SnapshotRow } from "@/lib/round-snapshots";
import { CLUB_OFFICER_ROLES, formatRoundDate, getTimeZone } from "@/lib/training-rounds";

export const dynamic = "force-dynamic";

/** Clubs at 0 listed by name before "and N more": the page has to fit one A4 sheet. */
const ZERO_LIST_LIMIT = 60;

function formatSavedAt(instant: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

function percent(part: number, whole: number) {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–";
}

function clubLabel(row: SnapshotRow) {
  return row.clubName ?? `Club ${row.clubNumber}`;
}

function place(row: SnapshotRow) {
  return [row.division && `Div ${row.division}`, row.area && `Area ${row.area}`]
    .filter(Boolean)
    .join(", ");
}

/**
 * Print rules: an A4 portrait sheet with only the summary. The admin shell (header, sidebar) is
 * hidden by element, and everything outside #round-summary made invisible, as the certificate
 * page does.
 */
function SummaryPrintStyles() {
  return (
    <style>{`
@page { size: A4 portrait; margin: 12mm; }
@media print {
  html, body { background: #fff !important; height: auto !important; }
  body > * header, body > * nav, body > * aside { display: none !important; }
  body * { visibility: hidden; }
  #round-summary, #round-summary * { visibility: visible; }
  #round-summary {
    position: absolute; left: 0; top: 0; width: 100%; margin: 0; padding: 0;
    font-size: 9.5pt; line-height: 1.3; color: #000;
  }
  #round-summary h2 { font-size: 15pt; }
  #round-summary table { font-size: 9pt; }
  #round-summary .summary-card { border-color: #999 !important; padding: 2mm 3mm !important; }
}
`}</style>
  );
}

export default async function RoundSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const { id } = await params;
  const round = await prisma.trainingRound.findUnique({ where: { id } });
  if (!round) notFound();

  const timeZone = getTimeZone();
  const result = await loadRoundResult(round);
  const { data } = result;
  const { summary } = data;
  const { divisions, topClubs, clubsAtZero } = buildRoundSummary(data);
  const roles = CLUB_OFFICER_ROLES.length;

  const headline = [
    {
      label: `Clubs with ${data.goal}+ of ${roles} trained`,
      value: `${summary.clubsMeetingGoal} of ${summary.clubs}`,
      note: percent(summary.clubsMeetingGoal, summary.clubs),
    },
    {
      label: `Clubs below ${data.goal}`,
      value: String(summary.clubsAtRisk),
      note: percent(summary.clubsAtRisk, summary.clubs),
    },
    {
      label: "Clubs with none trained",
      value: String(summary.clubsWithNoneTrained),
      note: percent(summary.clubsWithNoneTrained, summary.clubs),
    },
    {
      label: "Officer roles trained",
      value: String(summary.rolesTrained.total),
      note: `${summary.rolesTrained.online} online · ${summary.rolesTrained.inPerson} in person`,
    },
  ];

  return (
    <div className="space-y-4">
      <SummaryPrintStyles />
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/admin/rounds" className="text-sm underline">
          ← Training rounds
        </Link>
        <div className="flex flex-wrap gap-2">
          {result.source === "snapshot" ? (
            <ExternalButtonLink href={`/api/admin/rounds/${round.id}/snapshots`} variant="outline">
              Download CSV
            </ExternalButtonLink>
          ) : null}
          <PrintButton />
        </div>
      </div>

      <article id="round-summary" className="mx-auto max-w-4xl space-y-4">
        <header className="space-y-1">
          <p className="text-sm text-muted-foreground">Club officer training result</p>
          <h2 className="text-2xl font-semibold tracking-tight">{data.round.name}</h2>
          <p className="text-sm">
            {formatRoundDate(new Date(`${data.round.startsOn}T00:00:00Z`))} to{" "}
            {formatRoundDate(new Date(`${data.round.endsOn}T00:00:00Z`))} · goal: {data.goal} of{" "}
            {roles} club officers trained (DCP goal 9)
          </p>
          <p className="text-sm font-medium">
            {result.source === "snapshot"
              ? `Saved result, ${formatSavedAt(result.savedAt, timeZone)} (${timeZone}), by ${result.takenByName}.`
              : `Live data as of ${formatSavedAt(new Date(data.takenAt), timeZone)} (${timeZone}), not saved. Use Save round result on Training rounds to freeze it.`}
          </p>
          {data.clubScope === "tli" ? (
            <p className="text-xs text-muted-foreground">
              Clubs on TLI only: the Toastmasters club list couldn't be reached, so clubs with
              nobody registered aren't counted.
            </p>
          ) : null}
        </header>

        <section aria-label="Headline numbers" className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {headline.map((item) => (
            <div key={item.label} className="summary-card rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">{item.label}</p>
              <p className="text-xl font-semibold">{item.value}</p>
              <p className="text-xs text-muted-foreground">{item.note}</p>
            </div>
          ))}
        </section>

        <div className="grid gap-4 md:grid-cols-2 print:grid-cols-2">
          <section aria-labelledby="by-division" className="space-y-1">
            <h3 id="by-division" className="font-semibold">
              By division
            </h3>
            {divisions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No clubs.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th className="py-1 font-medium">Division</th>
                    <th className="py-1 text-right font-medium">At {data.goal}+ / clubs</th>
                    <th className="py-1 text-right font-medium">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {divisions.map((line) => (
                    <tr key={line.division} className="border-b last:border-0">
                      <td className="py-1">{line.division}</td>
                      <td className="py-1 text-right tabular-nums">
                        {line.meetingGoal} / {line.clubs}
                      </td>
                      <td className="py-1 text-right tabular-nums">
                        {percent(line.meetingGoal, line.clubs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section aria-labelledby="top-clubs" className="space-y-1">
            <h3 id="top-clubs" className="font-semibold">
              Top clubs
            </h3>
            {topClubs.length === 0 ? (
              <p className="text-sm text-muted-foreground">No club has an officer trained.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th className="py-1 font-medium">Club</th>
                    <th className="py-1 font-medium">Where</th>
                    <th className="py-1 text-right font-medium">Trained</th>
                  </tr>
                </thead>
                <tbody>
                  {topClubs.map((row) => (
                    <tr key={row.clubNumber} className="border-b last:border-0">
                      <td className="py-1">{clubLabel(row)}</td>
                      <td className="py-1 text-muted-foreground">{place(row)}</td>
                      <td className="py-1 text-right tabular-nums">
                        {row.trainedCount}/{roles}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>

        <section aria-labelledby="clubs-at-zero" className="space-y-1">
          <h3 id="clubs-at-zero" className="font-semibold">
            Clubs with no officer trained ({clubsAtZero.length})
          </h3>
          {clubsAtZero.length === 0 ? (
            <p className="text-sm text-muted-foreground">None: every club trained at least one.</p>
          ) : (
            <p className="text-sm leading-relaxed">
              {clubsAtZero
                .slice(0, ZERO_LIST_LIMIT)
                .map((row) => `${clubLabel(row)}${place(row) ? ` (${place(row)})` : ""}`)
                .join(" · ")}
              {clubsAtZero.length > ZERO_LIST_LIMIT
                ? ` · and ${clubsAtZero.length - ZERO_LIST_LIMIT} more (see the CSV).`
                : ""}
            </p>
          )}
        </section>
      </article>
    </div>
  );
}
