import { ButtonLink } from "@/components/ui/button-link";

/** For notFound() in learner pages, such as a course or certificate that doesn't exist. */
export default function LearnerNotFound() {
  return (
    <div className="mx-auto max-w-lg space-y-4 py-10 text-center">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h2 className="text-2xl font-semibold tracking-tight">We couldn&apos;t find that page</h2>
      <p className="text-muted-foreground">
        The course or certificate may have been moved or unpublished, or the link is mistyped.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <ButtonLink href="/dashboard">Go to dashboard</ButtonLink>
        <ButtonLink href="/courses" variant="outline">
          Browse courses
        </ButtonLink>
      </div>
    </div>
  );
}
