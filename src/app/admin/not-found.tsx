import { ButtonLink } from "@/components/ui/button-link";

/** For notFound() in admin pages, such as a course id that no longer exists. */
export default function AdminNotFound() {
  return (
    <div className="max-w-lg space-y-4 py-6">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h2 className="text-2xl font-semibold tracking-tight">Not found</h2>
      <p className="text-muted-foreground">It may have been deleted, or the link is out of date.</p>
      <div className="flex flex-wrap gap-2">
        <ButtonLink href="/admin">Admin overview</ButtonLink>
        <ButtonLink href="/admin/courses" variant="outline">
          Courses
        </ButtonLink>
      </div>
    </div>
  );
}
