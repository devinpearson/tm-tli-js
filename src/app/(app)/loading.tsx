import { cn } from "@/lib/utils";

function Bone({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)}
    />
  );
}

/** Shown in the learner shell while a page's data loads: a heading and a few course cards. */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading…</span>
      <div className="space-y-2">
        <Bone className="h-8 w-56" />
        <Bone className="h-4 w-80 max-w-full" />
      </div>
      {[0, 1, 2].map((key) => (
        <div key={key} className="space-y-4 rounded-xl border bg-card p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 space-y-2">
              <Bone className="h-5 w-2/3" />
              <Bone className="h-4 w-1/2" />
            </div>
            <Bone className="h-5 w-20 rounded-full" />
          </div>
          <Bone className="h-2 w-full rounded-full" />
          <Bone className="h-11 w-full" />
        </div>
      ))}
    </div>
  );
}
