import { Badge } from "@/components/ui/badge";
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
  type ClubRow,
  NO_CLUB_LABEL,
  OFFICERS_TRAINED_GOAL,
  type TrainedPerson,
} from "@/lib/training-rounds";

const SELECT_CLASS =
  "min-h-11 w-full rounded-lg border border-input bg-transparent px-2.5 text-base md:text-sm";

type Filters = { round: string; district: string; division: string; area: string };

function FilterSelect({
  name,
  label,
  value,
  options,
}: {
  name: keyof Filters;
  label: string;
  value: string;
  options: string[];
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={`club-filter-${name}`} className="text-sm font-medium">
        {label}
      </label>
      <select id={`club-filter-${name}`} name={name} defaultValue={value} className={SELECT_CLASS}>
        <option value="">All</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A plain GET form, so the filters are in the URL and can be bookmarked or shared. */
export function ClubReportFilters({
  rounds,
  filters,
  options,
}: {
  rounds: { id: string; name: string; label: string }[];
  filters: Filters;
  options: { districts: string[]; divisions: string[]; areas: string[] };
}) {
  const csvParams = new URLSearchParams({
    ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)),
    format: "csv",
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Filters</CardTitle>
      </CardHeader>
      <CardContent>
        <form method="get" className="grid gap-4 md:grid-cols-4">
          <div className="space-y-2">
            <label htmlFor="club-filter-round" className="text-sm font-medium">
              Round
            </label>
            <select
              id="club-filter-round"
              name="round"
              defaultValue={filters.round}
              className={SELECT_CLASS}
            >
              {rounds.map((round) => (
                <option key={round.id} value={round.id}>
                  {round.label}
                </option>
              ))}
            </select>
          </div>
          <FilterSelect
            name="district"
            label="District"
            value={filters.district}
            options={options.districts}
          />
          <FilterSelect
            name="division"
            label="Division"
            value={filters.division}
            options={options.divisions}
          />
          <FilterSelect name="area" label="Area" value={filters.area} options={options.areas} />
          <div className="flex flex-col gap-2 md:col-span-4 md:flex-row">
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/80"
            >
              Show
            </button>
            <ExternalButtonLink
              href={`/api/admin/clubs?${csvParams.toString()}`}
              variant="outline"
              className="w-full md:w-auto"
            >
              Export CSV
            </ExternalButtonLink>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function ClubReportSummary({
  clubsMeetingGoal,
  clubsWithTraining,
}: {
  clubsMeetingGoal: number;
  clubsWithTraining: number;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Card>
        <CardHeader>
          <CardDescription>Clubs meeting the goal</CardDescription>
          <CardTitle className="text-3xl tabular-nums">{clubsMeetingGoal}</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          {OFFICERS_TRAINED_GOAL} or more of the 7 club officer roles trained this round.
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardDescription>Clubs with any training</CardDescription>
          <CardTitle className="text-3xl tabular-nums">{clubsWithTraining}</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          At least one member completed officer training this round.
        </CardContent>
      </Card>
    </div>
  );
}

function names(people: TrainedPerson[]) {
  return people.map((person) => person.name).join(", ");
}

function clubTitle(club: ClubRow) {
  if (!club.clubNumber) return NO_CLUB_LABEL;
  return club.clubName ? `${club.clubName} (#${club.clubNumber})` : `Club #${club.clubNumber}`;
}

function clubPlace(club: ClubRow) {
  return [
    club.district && `District ${club.district}`,
    club.division && `Division ${club.division}`,
    club.area && `Area ${club.area}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function GoalBadge({ club }: { club: ClubRow }) {
  if (!club.clubNumber) return <Badge variant="outline">Not counted</Badge>;
  return club.meetsGoal ? (
    <Badge>Meets goal</Badge>
  ) : (
    <Badge variant="secondary">{OFFICERS_TRAINED_GOAL - club.rolesCovered} more needed</Badge>
  );
}

function RoleList({ club }: { club: ClubRow }) {
  return (
    <dl className="grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
      {club.roles.map(({ role, people }) => (
        <div key={role} className="contents">
          <dt className="text-muted-foreground">{role}</dt>
          <dd className={people.length ? "font-medium" : "text-muted-foreground"}>
            {people.length ? names(people) : "—"}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function OtherCompletions({ club }: { club: ClubRow }) {
  if (club.otherCompletions.length === 0) return null;
  return (
    <p className="text-xs text-muted-foreground">
      Not counted (not a club officer role):{" "}
      {club.otherCompletions
        .map((person) => `${person.name} (${person.officerRole?.trim() || "no role given"})`)
        .join(", ")}
    </p>
  );
}

export function ClubReportList({ clubs }: { clubs: ClubRow[] }) {
  if (clubs.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No officer-training completions in this round for these filters yet.
      </p>
    );
  }

  return (
    <>
      <div className="space-y-3 md:hidden">
        {clubs.map((club) => (
          <Card key={club.clubNumber ?? "none"}>
            <CardHeader>
              <CardTitle className="text-base">{clubTitle(club)}</CardTitle>
              <CardDescription>{clubPlace(club) || "No district given"}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium tabular-nums">
                  {club.rolesCovered}/7 roles trained
                </span>
                <GoalBadge club={club} />
              </div>
              <RoleList club={club} />
              <OtherCompletions club={club} />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="hidden overflow-x-auto md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Club</TableHead>
              <TableHead>Roles trained</TableHead>
              <TableHead>Goal</TableHead>
              <TableHead>Trained officers by role</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {clubs.map((club) => (
              <TableRow key={club.clubNumber ?? "none"} className="align-top">
                <TableCell className="whitespace-normal">
                  <p className="font-medium">{clubTitle(club)}</p>
                  <p className="text-xs text-muted-foreground">{clubPlace(club)}</p>
                </TableCell>
                <TableCell className="tabular-nums">{club.rolesCovered}/7</TableCell>
                <TableCell>
                  <GoalBadge club={club} />
                </TableCell>
                <TableCell className="space-y-2 whitespace-normal">
                  <RoleList club={club} />
                  <OtherCompletions club={club} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
