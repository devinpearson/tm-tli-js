/** Fallback for top-level pages without their own loading state (the landing and verify pages). */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-3xl space-y-4 px-4 py-16">
      <span className="sr-only">Loading…</span>
      <div className="h-8 w-64 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      <div className="h-4 w-full max-w-md animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      <div className="h-40 w-full animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
    </div>
  );
}
