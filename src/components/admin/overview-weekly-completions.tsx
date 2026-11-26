import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { niceCeiling, type WeekCount } from "@/lib/admin-stats";

const weekLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function plural(count: number, word: string) {
  return `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * Completions per week as columns. The chart is decorative for screen readers; the visually
 * hidden table below it has the same numbers.
 */
export function OverviewWeeklyCompletions({ weeks }: { weeks: WeekCount[] }) {
  const total = weeks.reduce((sum, week) => sum + week.count, 0);
  const latest = weeks.at(-1)?.count ?? 0;
  const top = niceCeiling(Math.max(...weeks.map((w) => w.count), 0));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Completions per week</CardTitle>
        <CardDescription>
          {plural(total, "completion")} in the last 12 weeks · {latest.toLocaleString("en")} this
          week. Weeks start on Monday; retakes count again.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div aria-hidden className="flex gap-2">
          <div className="flex h-36 flex-col justify-between text-right text-xs text-muted-foreground tabular-nums">
            <span className="-translate-y-1/2">{top}</span>
            <span className="translate-y-1/2">0</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative flex h-36 items-end gap-0.5 border-b border-t border-border">
              {weeks.map((week, index) => {
                const align =
                  index < 2
                    ? "left-0"
                    : index >= weeks.length - 2
                      ? "right-0"
                      : "left-1/2 -translate-x-1/2";
                return (
                  <div
                    key={week.weekStart.toISOString()}
                    className="group relative flex h-full flex-1 items-end justify-center hover:bg-muted/60"
                  >
                    {week.count > 0 ? (
                      <div
                        className="w-full max-w-6 rounded-t-[4px] bg-primary"
                        style={{ height: `${(week.count / top) * 100}%` }}
                      />
                    ) : null}
                    <span
                      className={`pointer-events-none absolute bottom-full ${align} z-10 mb-1 hidden whitespace-nowrap rounded-md bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10 group-hover:block`}
                    >
                      {weekLabel.format(week.weekStart)} · {week.count}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-1 flex gap-0.5 text-xs text-muted-foreground">
              {weeks.map((week, index) => {
                const last = index === weeks.length - 1;
                const show = index % 4 === 0 || last;
                return (
                  <div
                    key={week.weekStart.toISOString()}
                    className={`flex flex-1 whitespace-nowrap ${last ? "justify-end" : index === 0 ? "justify-start" : "justify-center"}`}
                  >
                    {show ? weekLabel.format(week.weekStart) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <table className="sr-only">
          <caption>Course completions per week, last 12 weeks</caption>
          <thead>
            <tr>
              <th scope="col">Week starting</th>
              <th scope="col">Completions</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week.weekStart.toISOString()}>
                <td>{weekLabel.format(week.weekStart)}</td>
                <td>{week.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
