"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type AudienceCompletion,
  formatAudienceCompletion,
  forWhomLabel,
} from "@/lib/recommendations";

export function CreateCourseForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    const response = await fetch("/api/admin/courses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });

    const data = await response.json();
    setLoading(false);

    if (!response.ok) {
      setError(data.error ?? "Unable to create course.");
      return;
    }

    router.push(`/admin/courses/${data.id}`);
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>New course</CardTitle>
        <CardDescription>
          Start with a title; you'll set everything else on the next page. New courses are hidden
          from learners until you publish them.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="title">Course title</Label>
            <Input
              id="title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
            />
            <p className="text-xs text-muted-foreground">
              For example "Club Officer Essentials". The course's web address is made from it.
            </p>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" className="min-h-11 w-full md:w-auto" disabled={loading}>
            {loading ? "Creating..." : "Create course"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

type CourseListItem = {
  id: string;
  title: string;
  slug: string;
  published: boolean;
  _count: { courseProgress: number };
  targetRoles: string[];
  audience: AudienceCompletion;
  /** Officer-training courses: "4 learners have completed it in Round 2." (backlog 9.7). */
  thisRound?: string | null;
  /** "Publishes 1 Dec 09:00 (Africa/Johannesburg)" and the like; empty without a schedule. */
  schedule?: string[];
};

export function CourseList({ courses }: { courses: CourseListItem[] }) {
  return (
    <div className="space-y-3">
      {courses.map((course) => (
        <Card key={course.id}>
          <CardHeader className="gap-2">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <CardTitle className="text-lg">{course.title}</CardTitle>
                <CardDescription>
                  {course.published ? "Published" : "Draft (hidden from learners)"} · /courses/
                  {course.slug} · {course._count.courseProgress} enrolled
                </CardDescription>
                {course.schedule?.length ? (
                  <p className="mt-1 text-sm font-medium">{course.schedule.join(" · ")}</p>
                ) : null}
                <p className="mt-1 text-sm">{forWhomLabel(course.targetRoles)}</p>
                <p className="text-sm text-muted-foreground">
                  {formatAudienceCompletion(course.targetRoles, course.audience)}
                  {course.thisRound ? ` ${course.thisRound}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ButtonLink href={`/admin/courses/${course.id}`} variant="outline">
                  Manage
                </ButtonLink>
                <ButtonLink href={`/courses/${course.slug}`} variant="secondary">
                  {course.published ? "View" : "Preview"}
                </ButtonLink>
              </div>
            </div>
          </CardHeader>
        </Card>
      ))}
    </div>
  );
}
