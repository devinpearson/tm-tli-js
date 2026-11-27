import { ClubReminderActions } from "@/components/admin/club-reminder-actions";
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
  type ClubStatusRow,
  type OfficerStatus,
  type OfficialListState,
  type RoleStatus,
  roleStatusLabel,
} from "@/lib/club-status";
import { formatOfficerRoles } from "@/lib/officer-roles";
import {
  CLUB_OFFICER_ROLES,
  type ClubOfficerRole,
  NO_CLUB_LABEL,
  OFFICERS_TRAINED_GOAL,
  trainingMethod,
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
  clubs,
  clubsMeetingGoal,
  clubsAtRisk,
  clubsWithNoneTrained,
}: {
  clubs: number;
  clubsMeetingGoal: number;
  clubsAtRisk: number;
  clubsWithNoneTrained: number;
}) {
  const tiles = [
    {
      label: "Clubs meeting the goal",
      value: clubsMeetingGoal,
      note: `${OFFICERS_TRAINED_GOAL} or more of the 7 club officer roles trained this round.`,
    },
    {
      label: "Clubs at risk",
      value: clubsAtRisk,
      note: `Fewer than ${OFFICERS_TRAINED_GOAL} roles trained, of ${clubs} club${clubs === 1 ? "" : "s"} listed.`,
    },
    {
      label: "Clubs with nobody trained",
      value: clubsWithNoneTrained,
      note: "No club officer has finished officer training this round.",
    },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {tiles.map((tile) => (
        <Card key={tile.label}>
          <CardHeader>
            <CardDescription>{tile.label}</CardDescription>
            <CardTitle className="text-3xl tabular-nums">{tile.value}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">{tile.note}</CardContent>
        </Card>
      ))}
    </div>
  );
}

/** Says where the club list came from, and when Toastmasters' list couldn't be fetched. */
export function OfficialListNotice({ official }: { official: OfficialListState }) {
  if (official.state === "ok") {
    return (
      <p className="text-sm text-muted-foreground">
        Every club in District {official.districts.join(", ")} is listed, from the Toastmasters
        reports, including clubs with nobody registered on TLI yet.
      </p>
    );
  }
  if (official.state === "none") {
    return (
      <p className="text-sm text-muted-foreground">
        Only clubs with registered officers or completions are listed: nobody has a district on
        their profile yet, so the Toastmasters club list wasn't fetched.
      </p>
    );
  }
  return (
    <p role="status" className="rounded-lg border border-dashed p-3 text-sm">
      The official Toastmasters club list for District {official.unavailableDistricts.join(", ")} is
      unavailable right now, so only clubs with registered officers or completions are listed and
      Toastmasters' own counts are missing. Try again later.
    </p>
  );
}

export type ClubReportItem = {
  club: ClubStatusRow;
  /** Null for the "No club given" bucket. */
  actions: {
    roundId: string;
    canRemind: boolean;
    disabledReason: string | null;
    lastReminded: string | null;
    whatsAppMessage: string;
    /** Where "Remind outstanding officers" posts; the admin endpoint by default. */
    endpoint?: string;
  } | null;
};

const ROLE_SHORT: Partial<Record<ClubOfficerRole, string>> = {
  "Club President": "President",
  "Vice President Education": "VPE",
  "Vice President Membership": "VPM",
  "Vice President Public Relations": "VPPR",
  "Club Secretary": "Secretary",
  "Club Treasurer": "Treasurer",
  "Sergeant at Arms": "SAA",
};

const STATUS_VARIANT: Record<OfficerStatus, "default" | "secondary" | "outline"> = {
  trained: "default",
  in_progress: "secondary",
  registered: "outline",
  not_registered: "outline",
};

function clubTitle(club: ClubStatusRow) {
  if (!club.clubNumber) return NO_CLUB_LABEL;
  return club.clubName ? `${club.clubName} (#${club.clubNumber})` : `Club #${club.clubNumber}`;
}

function clubPlace(club: ClubStatusRow) {
  return [
    club.district && `District ${club.district}`,
    club.division && `Division ${club.division}`,
    club.area && `Area ${club.area}`,
    club.clubStatus && club.clubStatus !== "Active" ? club.clubStatus : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function GoalBadge({ club }: { club: ClubStatusRow }) {
  if (!club.clubNumber) return <Badge variant="outline">Not counted</Badge>;
  return club.meetsGoal ? (
    <Badge>Meets goal</Badge>
  ) : (
    <Badge variant="secondary">Needs {club.needed} more</Badge>
  );
}

function TrainedCount({ club }: { club: ClubStatusRow }) {
  return (
    <div className="space-y-1">
      <p className="font-medium tabular-nums">
        {club.trainedCount}/{CLUB_OFFICER_ROLES.length} trained on TLI
      </p>
      {club.officialTrained !== null ? (
        <p className="text-xs text-muted-foreground">Toastmasters says {club.officialTrained}</p>
      ) : null}
    </div>
  );
}

function RoleCell({ role }: { role: RoleStatus }) {
  const people =
    role.status === "trained"
      ? role.trained.map(
          (person) =>
            `${person.name}${trainingMethod(person) === "in_person" ? " (in person)" : ""}`,
        )
      : role.outstanding.map(
          (person) =>
            `${person.name}${role.outstanding.length > 1 && person.status === "in_progress" ? " (started)" : ""}`,
        );
  return (
    <div className="space-y-1">
      <Badge variant={STATUS_VARIANT[role.status]} className="h-auto text-left whitespace-normal">
        {roleStatusLabel(role)}
      </Badge>
      {people.length ? <p className="text-xs">{people.join(", ")}</p> : null}
    </div>
  );
}

function RoleList({ club }: { club: ClubStatusRow }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
      {club.roles.map((role) => (
        <div key={role.role} className="contents">
          <dt className="text-muted-foreground">{role.role}</dt>
          <dd>
            <RoleCell role={role} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function OtherCompletions({ club }: { club: ClubStatusRow }) {
  if (club.otherCompletions.length === 0) return null;
  return (
    <p className="text-xs text-muted-foreground">
      Not counted (not a club officer role):{" "}
      {club.otherCompletions
        .map((person) => `${person.name} (${formatOfficerRoles(person) || "no role given"})`)
        .join(", ")}
    </p>
  );
}

function Actions({ item }: { item: ClubReportItem }) {
  if (!item.actions || !item.club.clubNumber) return null;
  return (
    <ClubReminderActions
      clubLabel={item.club.clubName ?? `club ${item.club.clubNumber}`}
      clubNumber={item.club.clubNumber}
      {...item.actions}
    />
  );
}

export function ClubReportList({ items }: { items: ClubReportItem[] }) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No clubs for these filters: nobody registered there has a club officer role and no officer
        training was completed there this round.
      </p>
    );
  }

  return (
    <>
      <div className="space-y-3 lg:hidden">
        {items.map((item) => (
          <Card key={item.club.clubNumber ?? "none"}>
            <CardHeader>
              <CardTitle className="text-base">
                <h3>{clubTitle(item.club)}</h3>
              </CardTitle>
              <CardDescription>{clubPlace(item.club) || "No district given"}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-start gap-3 text-sm">
                <TrainedCount club={item.club} />
                <GoalBadge club={item.club} />
              </div>
              <RoleList club={item.club} />
              <OtherCompletions club={item.club} />
              <Actions item={item} />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="hidden overflow-x-auto lg:block">
        <Table>
          <caption className="sr-only">
            Officer training status per club and role, clubs furthest from the goal first
          </caption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Club</TableHead>
              <TableHead scope="col">Trained</TableHead>
              {CLUB_OFFICER_ROLES.map((role) => (
                <TableHead key={role} scope="col">
                  <abbr title={role} className="no-underline">
                    {ROLE_SHORT[role] ?? role}
                  </abbr>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.club.clubNumber ?? "none"} className="align-top">
                <TableHead
                  scope="row"
                  className="h-auto min-w-52 py-2 font-normal whitespace-normal"
                >
                  <p className="font-medium">{clubTitle(item.club)}</p>
                  <p className="text-xs text-muted-foreground">{clubPlace(item.club)}</p>
                  <OtherCompletions club={item.club} />
                  <div className="mt-3">
                    <Actions item={item} />
                  </div>
                </TableHead>
                <TableCell className="space-y-2 whitespace-normal">
                  <TrainedCount club={item.club} />
                  <GoalBadge club={item.club} />
                </TableCell>
                {item.club.roles.map((role) => (
                  <TableCell key={role.role} className="min-w-20 whitespace-normal">
                    <RoleCell role={role} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
