import Link from "next/link";
import { redirect } from "next/navigation";

import {
  ClubReportFilters,
  ClubReportList,
  ClubReportSummary,
} from "@/components/admin/club-report";
import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import {
  dateKey,
  filterClubs,
  filterOptions,
  loadClubReport,
  roundStatus,
  summarizeClubs,
} from "@/lib/training-rounds";

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export default async function AdminClubsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const query = await searchParams;
  const { rounds, round, clubs, timeZone } = await loadClubReport(first(query.round) || null);

  const header = (
    <div>
      <h2 className="text-2xl font-semibold tracking-tight">Clubs</h2>
      <p className="mt-1 text-muted-foreground">
        Club officers trained per training round, for Distinguished Club Program goal 9: at least
        four of the seven club officers trained in each round.
      </p>
    </div>
  );

  if (!round) {
    return (
      <div className="space-y-6">
        {header}
        <p className="text-sm text-muted-foreground">
          No training rounds yet. <Link href="/admin/rounds">Add a training round</Link> with the
          district's dates to see which clubs have trained their officers.
        </p>
      </div>
    );
  }

  const filters = {
    round: round.id,
    district: first(query.district),
    division: first(query.division),
    area: first(query.area),
  };
  const visible = filterClubs(clubs, filters);
  const now = new Date();
  const roundOptions = rounds.map((item) => {
    const status = roundStatus(item, now, timeZone);
    return {
      id: item.id,
      name: item.name,
      label: status === "current" ? `${item.name} (current)` : item.name,
    };
  });

  return (
    <div className="space-y-6">
      {header}
      <details className="rounded-lg border p-4 text-sm [&_li]:leading-relaxed">
        <summary className="cursor-pointer font-medium">How clubs are counted</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>
            Only completions of courses marked "Counts towards officer training" count, and only
            when they fall within the round's dates ({dateKey(round.startsOn)} to{" "}
            {dateKey(round.endsOn)}, {timeZone} time).
          </li>
          <li>
            The club, role, district, division and area are what the learner had on their profile
            when they completed the course.
          </li>
          <li>
            A role is trained when at least one person in it completed officer training this round.
            Each person counts once, under the role they had at their latest completion.
          </li>
          <li>
            District roles (Area Director and up), "Other" and missing roles are listed but don't
            count towards the club's four.
          </li>
        </ul>
      </details>
      <ClubReportFilters rounds={roundOptions} filters={filters} options={filterOptions(clubs)} />
      <ClubReportSummary {...summarizeClubs(visible)} />
      <ClubReportList clubs={visible} />
    </div>
  );
}
