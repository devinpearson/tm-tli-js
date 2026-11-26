import { cn } from "@/lib/utils";

function Bone({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)}
    />
  );
}

/** The sign-in and registration card while it loads. */
export default function Loading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-md space-y-5 rounded-xl border bg-card p-6"
    >
      <span className="sr-only">Loading…</span>
      <div className="space-y-2">
        <Bone className="h-6 w-32" />
        <Bone className="h-4 w-64 max-w-full" />
      </div>
      {[0, 1].map((key) => (
        <div key={key} className="space-y-2">
          <Bone className="h-4 w-24" />
          <Bone className="h-11 w-full" />
        </div>
      ))}
      <Bone className="h-11 w-full" />
    </div>
  );
}
