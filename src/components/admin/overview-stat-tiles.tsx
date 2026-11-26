import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Tile = { label: string; value: number; note?: string };

/** The four headline numbers at the top of /admin. */
export function OverviewStatTiles({
  learners,
  admins,
  activeLearners,
  recentCompletions,
  publishedCourses,
}: {
  learners: number;
  admins: number;
  activeLearners: number;
  recentCompletions: number;
  publishedCourses: number;
}) {
  const tiles: Tile[] = [
    {
      label: "Learners registered",
      value: learners,
      note: admins > 0 ? `Including ${admins} admin${admins === 1 ? "" : "s"}` : undefined,
    },
    { label: "Active in the last 30 days", value: activeLearners, note: "Watched any lesson" },
    { label: "Completions in the last 30 days", value: recentCompletions },
    { label: "Courses published", value: publishedCourses },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
      {tiles.map((tile) => (
        <Card key={tile.label}>
          <CardHeader>
            <CardDescription>{tile.label}</CardDescription>
            <CardTitle className="text-3xl font-semibold">
              {tile.value.toLocaleString("en")}
            </CardTitle>
            {tile.note ? <p className="text-xs text-muted-foreground">{tile.note}</p> : null}
          </CardHeader>
        </Card>
      ))}
    </div>
  );
}
