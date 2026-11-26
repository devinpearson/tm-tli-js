import { cn } from "@/lib/utils";

function Bone({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)}
    />
  );
}

/** Shown beside the admin navigation while a page loads: a heading, stat tiles and a table. */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading…</span>
      <div className="space-y-2">
        <Bone className="h-8 w-48" />
        <Bone className="h-4 w-72 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="space-y-2 rounded-xl border bg-card p-4">
            <Bone className="h-4 w-20" />
            <Bone className="h-7 w-12" />
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="border-b p-4">
          <Bone className="h-5 w-40" />
        </div>
        {[0, 1, 2, 3, 4].map((key) => (
          <div key={key} className="flex items-center gap-4 border-b p-4 last:border-b-0">
            <Bone className="h-4 flex-1" />
            <Bone className="h-4 w-24" />
            <Bone className="hidden h-4 w-16 sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}
