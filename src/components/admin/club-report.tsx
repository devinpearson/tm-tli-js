import { ClubNotes } from "@/components/admin/club-notes";
import { ClubReminderActions } from "@/components/admin/club-reminder-actions";
import { CopyText } from "@/components/admin/copy-text";
import { ClubVisitForm } from "@/components/leader/club-visit-form";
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
import { CLUB_NOTE_MAX_LENGTH, CLUB_TIMELINE_SHOWN, type TimelineEntry } from "@/lib/club-notes";
import type { clubReminderActions } from "@/lib/club-reminders";
import { areaLabel, clubStatusLabel, sectionClubs } from "@/lib/club-sections";
import {
  type ClubStatusRow,
  goalStatusLabel,
  type OfficerStatus,
  type OfficialListState,
  officialDifference,
  type RoleStatus,
  roleStatusLabel,
  trainedLastRoundText,
} from "@/lib/club-status";
import { CLUB_VISIT_NOTE_MAX_LENGTH, type ClubVisitStatus } from "@/lib/club-visits";
import { formatOfficerRoles } from "@/lib/officer-roles";
import { type OfficialDifferenceKind, officialCountLabel } from "@/lib/official-count";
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
  earlyNote,
}: {
  clubs: number;
  clubsMeetingGoal: number;
  clubsAtRisk: number;
  clubsWithNoneTrained: number;
  /** Early in the round (backlog 8.8): "Round 2 started yesterday", in place of "at risk". */
  earlyNote?: string | null;
}) {
  const tiles = [
    {
      label: "Clubs meeting the goal",
      value: clubsMeetingGoal,
      note: `${OFFICERS_TRAINED_GOAL} or more of the 7 club officer roles trained this round.`,
    },
    {
      label: earlyNote ? "Below the goal so far" : "Clubs at risk",
      value: clubsAtRisk,
      note: earlyNote
        ? `${earlyNote}: too early to call clubs at risk. ${clubs} club${clubs === 1 ? "" : "s"} listed.`
        : `Fewer than ${OFFICERS_TRAINED_GOAL} roles trained, of ${clubs} club${clubs === 1 ? "" : "s"} listed.`,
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
  actions:
    | (Omit<ReturnType<typeof clubReminderActions>, "endpoint"> & {
        /** Where "Remind outstanding officers" previews and posts; the admin endpoint by default. */
        endpoint?: string;
      })
    | null;
  /** The club's notes and reminders; null for the "No club given" bucket. */
  notes?: { endpoint: string; roundId: string; entries: TimelineEntry[] } | null;
  /**
   * Club visits (backlog 8.3), on the leader page: the club's visit in the visit round shown, and
   * where to record one. Absent elsewhere.
   */
  visit?: ClubVisitItem | null;
};

export type ClubVisitItem = {
  /** "/api/leader/clubs/visits". */
  endpoint: string;
  /** The training round the page shows, for the scope check. */
  roundId: string;
  /** "First-round visits 2026–27". */
  roundName: string;
  /** "YYYY-MM-DD" in the district's time zone. */
  today: string;
  /** The club's visit in that visit round, or null when it hasn't been visited. */
  status: ClubVisitStatus | null;
};

/** The registration link and message shared with clubs nobody has registered from. */
export type ClubInvite = { url: string; message: string };

/**
 * How to word Toastmasters' count beside each club: who's reading (admins can credit training,
 * leaders can't), the district's time zone, and optional links after a reason (admins: the
 * reconciliation list for "Not yet reported", crediting for "Trained elsewhere").
 */
export type OfficialCountContext = {
  audience: "admin" | "leader";
  timeZone: string;
  now?: Date;
  links?: Partial<Record<OfficialDifferenceKind, { href: string; label: string }>>;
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
    areaLabel(club),
    clubStatusLabel(club.clubStatus),
  ]
    .filter(Boolean)
    .join(" · ");
}

function GoalBadge({ club, finished = false }: { club: ClubStatusRow; finished?: boolean }) {
  if (!club.clubNumber) return <Badge variant="outline">Not counted</Badge>;
  // "by Toastmasters' count" when their count is the higher one (backlog 8.2).
  return (
    <Badge variant={club.meetsGoal ? "default" : "secondary"}>
      {goalStatusLabel(club, finished)}
    </Badge>
  );
}

/** "Visited 12 Nov 2026 · report sent" or "Not visited yet". */
function visitLabel(visit: ClubVisitItem) {
  if (!visit.status) return "Not visited yet";
  return `Visited ${visit.status.visitedOn} · ${visit.status.reportSent ? "report sent" : "report not sent yet"}`;
}

function VisitLine({ item }: { item: ClubReportItem }) {
  if (!item.visit || !item.club.clubNumber) return null;
  return (
    <p className="text-xs text-muted-foreground">
      <span className={item.visit.status ? "font-medium text-foreground" : undefined}>
        {visitLabel(item.visit)}
      </span>{" "}
      ({item.visit.roundName.replace(/^./, (letter) => letter.toLowerCase())})
    </p>
  );
}

function officialLabel(club: ClubStatusRow, context: OfficialCountContext | undefined) {
  if (club.officialTrained === null) return null;
  return officialCountLabel(
    club.officialTrained,
    club.officialAsOf,
    context?.now,
    context?.timeZone,
  );
}

/** The one-line reason TLI and Toastmasters differ, with its link when there is one. */
function OfficialReason({
  club,
  context,
}: {
  club: ClubStatusRow;
  context: OfficialCountContext | undefined;
}) {
  if (!context) return null;
  const difference = officialDifference(club, context);
  if (!difference) return null;
  const link = context.links?.[difference.kind];
  return (
    <p className="text-xs text-muted-foreground">
      {difference.text}
      {link ? (
        <>
          {" · "}
          <a
            href={link.href}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {link.label}
          </a>
        </>
      ) : null}
    </p>
  );
}

function TrainedCount({
  club,
  context,
}: {
  club: ClubStatusRow;
  context: OfficialCountContext | undefined;
}) {
  const official = officialLabel(club, context);
  return (
    <div className="space-y-1">
      <p className="font-medium tabular-nums">
        {club.trainedCount}/{CLUB_OFFICER_ROLES.length} trained on TLI
      </p>
      {official ? <p className="text-xs text-muted-foreground">{official}</p> : null}
      <OfficialReason club={club} context={context} />
    </div>
  );
}

function RoleCell({ role, finished = false }: { role: RoleStatus; finished?: boolean }) {
  // A finished round says only whether the role was trained in it (backlog 9.4): who holds it
  // now, and whether they've started, is today's state, not the round's.
  const people =
    finished && role.status !== "trained"
      ? []
      : role.status === "trained"
        ? role.trained.map(
            (person) =>
              `${person.name}${trainingMethod(person) === "in_person" ? " (in person)" : ""}`,
          )
        : role.outstanding.map(
            (person) =>
              `${person.name}${
                person.trainedLastRound
                  ? ` (${trainedLastRoundText(person.trainedLastRound)})`
                  : role.outstanding.length > 1 && person.status === "in_progress"
                    ? " (started)"
                    : ""
              }`,
          );
  return (
    <div className="space-y-1">
      <Badge variant={STATUS_VARIANT[role.status]} className="h-auto text-left whitespace-normal">
        {roleStatusLabel(role, finished)}
      </Badge>
      {people.length ? <p className="text-xs">{people.join(", ")}</p> : null}
    </div>
  );
}

function RoleList({ club, finished = false }: { club: ClubStatusRow; finished?: boolean }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
      {club.roles.map((role) => (
        <div key={role.role} className="contents">
          <dt className="text-muted-foreground">{role.role}</dt>
          <dd>
            <RoleCell role={role} finished={finished} />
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
  if (!item.club.clubNumber) return null;
  const label = item.club.clubName ?? `club ${item.club.clubNumber}`;
  return (
    <div className="space-y-3">
      {item.actions ? (
        <ClubReminderActions
          clubLabel={label}
          clubNumber={item.club.clubNumber}
          {...item.actions}
        />
      ) : null}
      {item.visit ? (
        <ClubVisitForm
          clubLabel={label}
          clubNumber={item.club.clubNumber}
          roundId={item.visit.roundId}
          endpoint={item.visit.endpoint}
          today={item.visit.today}
          maxLength={CLUB_VISIT_NOTE_MAX_LENGTH}
        />
      ) : null}
      {item.notes ? (
        <ClubNotes
          clubLabel={label}
          clubNumber={item.club.clubNumber}
          roundId={item.notes.roundId}
          endpoint={item.notes.endpoint}
          visitsEndpoint={item.visit?.endpoint}
          entries={item.notes.entries}
          maxLength={CLUB_NOTE_MAX_LENGTH}
          shown={CLUB_TIMELINE_SHOWN}
        />
      ) : null}
    </div>
  );
}

function itemKey(item: ClubReportItem) {
  return item.club.clubNumber ?? "none";
}

/** Each club in full: a card per club on phones, one row per club in a table on wide screens. */
function ClubTable({
  items,
  caption,
  context,
  finished = false,
}: {
  items: ClubReportItem[];
  caption: string;
  context?: OfficialCountContext;
  /** The round has ended: each club's badge says met or missed. */
  finished?: boolean;
}) {
  return (
    <>
      <div className="space-y-3 lg:hidden">
        {items.map((item) => (
          <Card key={itemKey(item)}>
            <CardHeader>
              <CardTitle className="text-base">
                <h4>{clubTitle(item.club)}</h4>
              </CardTitle>
              <CardDescription>{clubPlace(item.club) || "No district given"}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-start gap-3 text-sm">
                <TrainedCount club={item.club} context={context} />
                <GoalBadge club={item.club} finished={finished} />
              </div>
              <VisitLine item={item} />
              <RoleList club={item.club} finished={finished} />
              <OtherCompletions club={item.club} />
              <Actions item={item} />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="hidden overflow-x-auto lg:block">
        <Table>
          <caption className="sr-only">{caption}</caption>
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
              <TableRow key={itemKey(item)} className="align-top">
                <TableHead
                  scope="row"
                  className="h-auto min-w-64 py-2 font-normal whitespace-normal"
                >
                  <p className="font-medium">{clubTitle(item.club)}</p>
                  <p className="text-xs text-muted-foreground">{clubPlace(item.club)}</p>
                  <VisitLine item={item} />
                  <OtherCompletions club={item.club} />
                  <div className="mt-3">
                    <Actions item={item} />
                  </div>
                </TableHead>
                <TableCell className="space-y-2 whitespace-normal">
                  <TrainedCount club={item.club} context={context} />
                  <GoalBadge club={item.club} finished={finished} />
                </TableCell>
                {item.club.roles.map((role) => (
                  <TableCell key={role.role} className="min-w-20 whitespace-normal">
                    <RoleCell role={role} finished={finished} />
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

/** One line per club (name, area, counts); its roles and follow-up only when opened. */
function CompactClubList({
  items,
  label,
  context,
  finished = false,
}: {
  items: ClubReportItem[];
  label: string;
  context?: OfficialCountContext;
  finished?: boolean;
}) {
  return (
    <ul className="divide-y rounded-lg border" aria-label={label}>
      {items.map((item) => {
        const area = areaLabel(item.club);
        return (
          <li key={itemKey(item)}>
            <details className="group p-3 text-sm">
              <summary className="flex min-h-8 cursor-pointer flex-wrap items-baseline gap-x-2">
                <span className="font-medium">{clubTitle(item.club)}</span>
                <span className="text-xs text-muted-foreground">
                  {[
                    area,
                    `${item.club.trainedCount}/${CLUB_OFFICER_ROLES.length} on TLI`,
                    officialLabel(item.club, context),
                    item.visit && item.club.clubNumber ? visitLabel(item.visit) : null,
                    item.notes?.entries.length
                      ? `${item.notes.entries.length} follow-up${item.notes.entries.length === 1 ? "" : "s"}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </summary>
              <div className="mt-3 space-y-3">
                <OfficialReason club={item.club} context={context} />
                <RoleList club={item.club} finished={finished} />
                <OtherCompletions club={item.club} />
                <Actions item={item} />
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function Section({
  id,
  title,
  count,
  description,
  children,
}: {
  id: string;
  title: string;
  count: number;
  description: React.ReactNode;
  children: React.ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div>
        <h3 id={id} className="text-lg font-semibold tracking-tight">
          {title} <span className="text-muted-foreground tabular-nums">({count})</span>
        </h3>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  );
}

function plural(count: number, one: string, many: string) {
  return count === 1 ? one : many;
}

/**
 * ClubTable, split by area for a Division Director (backlog 9.3): their "Act now" list mixed four
 * areas, so they couldn't see which Area Director's clubs these were. One table per area, in area
 * order, each in its clubs' order; a single area is one table as before.
 */
function AreaGroupedTables({
  items,
  caption,
  context,
  finished = false,
  groupByArea,
}: {
  items: ClubReportItem[];
  caption: string;
  context?: OfficialCountContext;
  finished?: boolean;
  groupByArea: boolean;
}) {
  const groups = new Map<string, ClubReportItem[]>();
  for (const item of items) {
    const area = areaLabel(item.club) ?? "No area";
    groups.set(area, [...(groups.get(area) ?? []), item]);
  }
  if (!groupByArea || groups.size < 2) {
    return <ClubTable items={items} caption={caption} context={context} finished={finished} />;
  }
  return (
    <div className="space-y-5">
      {[...groups.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([area, group]) => (
          <div key={area} className="space-y-2">
            <h4 className="text-sm font-semibold">
              {area} <span className="text-muted-foreground tabular-nums">({group.length})</span>
            </h4>
            <ClubTable
              items={group}
              caption={`${caption}: ${area}`}
              context={context}
              finished={finished}
            />
          </div>
        ))}
    </div>
  );
}

/**
 * The clubs in the order a leader acts on them (src/lib/club-sections.ts): "Act now", "At the
 * goal", "No officers on TLI yet" (one compact list with the registration link to share) and "Other
 * clubs".
 */
export function ClubReportList({
  items,
  invite,
  official,
  finished = false,
  groupByArea = false,
}: {
  items: ClubReportItem[];
  /** The registration link and message for clubs with nobody on TLI. */
  invite?: ClubInvite | null;
  /** How to word Toastmasters' count and the reason for a difference beside each club. */
  official?: OfficialCountContext;
  /**
   * The round has ended (backlog 8.2): each club's outcome, met or missed, instead of "Act now"
   * and the registration link. Callers leave out the reminder actions too.
   */
  finished?: boolean;
  /** Split the full tables by area (a Division Director's view, backlog 9.3). */
  groupByArea?: boolean;
}) {
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No clubs for these filters: nobody registered there has a club officer role and no officer
        training was completed there this round.
      </p>
    );
  }

  const sections = sectionClubs(items, (item) => item.club);
  const nobody = sections.nobodyYet.length;

  if (finished) {
    const missed = [...sections.actNow, ...sections.other, ...sections.nobodyYet].filter(
      (item) => item.club.clubNumber,
    );
    return (
      <div className="space-y-8">
        <Section
          id="clubs-missed"
          title="Missed goal 9"
          count={missed.length}
          description={`Fewer than ${OFFICERS_TRAINED_GOAL} of the 7 roles trained by the end of the round, by the higher of TLI's and Toastmasters' counts.`}
        >
          <AreaGroupedTables
            groupByArea={groupByArea}
            items={missed}
            caption="Clubs that missed goal 9 this round: officer training status per role"
            context={official}
            finished
          />
        </Section>
        <Section
          id="clubs-met"
          title="Met goal 9"
          count={sections.atGoal.length}
          description={`${OFFICERS_TRAINED_GOAL} or more of the 7 roles trained in the round, by TLI's or Toastmasters' count.`}
        >
          <CompactClubList
            items={sections.atGoal}
            label="Clubs that met goal 9"
            context={official}
            finished
          />
        </Section>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <Section
        id="clubs-act-now"
        title="Act now"
        count={sections.actNow.length}
        description={`Someone registered hasn't finished, or the club is one or two short of ${OFFICERS_TRAINED_GOAL}. Closest to the goal first.`}
      >
        <AreaGroupedTables
          groupByArea={groupByArea}
          items={sections.actNow}
          caption="Clubs to act on now, closest to the goal first: officer training status per role"
          context={official}
        />
      </Section>

      <Section
        id="clubs-at-goal"
        title="At the goal"
        count={sections.atGoal.length}
        description={`${OFFICERS_TRAINED_GOAL} or more of the 7 roles trained this round, by TLI's or Toastmasters' count. Open a club to see who's left.`}
      >
        <CompactClubList items={sections.atGoal} label="Clubs at the goal" context={official} />
      </Section>

      <Section
        id="clubs-nobody-yet"
        title="No officers on TLI yet"
        count={nobody}
        description={`${nobody} ${plural(nobody, "club has", "clubs have")} no club officers registered on TLI and nothing trained. Share the registration link with their officers; open a club to see its roles.`}
      >
        {invite ? (
          <div className="space-y-2 rounded-lg border border-dashed p-3 text-sm">
            <p>
              Registration link: <span className="font-medium break-all">{invite.url}</span>
            </p>
            <CopyText
              items={[
                {
                  label: "Copy registration message",
                  text: invite.message,
                  copied: "Registration message copied. Paste it into the clubs' groups.",
                },
                {
                  label: "Copy link",
                  text: invite.url,
                  copied: "Registration link copied.",
                },
              ]}
            />
          </div>
        ) : null}
        <CompactClubList
          items={sections.nobodyYet}
          label="Clubs with no officers on TLI yet"
          context={official}
        />
      </Section>

      <Section
        id="clubs-other"
        title="Other clubs"
        count={sections.other.length}
        description={`Three or more short of ${OFFICERS_TRAINED_GOAL}, with nobody registered waiting to finish: the roles still to fill need officers to register.`}
      >
        <AreaGroupedTables
          groupByArea={groupByArea}
          items={sections.other}
          caption="Other clubs: officer training status per club and role"
          context={official}
        />
      </Section>
    </div>
  );
}
