import { redirect } from "next/navigation";

import { ReportsAdmin } from "@/components/admin/admin-panels";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAdmin } from "@/lib/admin";
import { formatRate, getQuizStats } from "@/lib/admin-stats";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTimeZone, listRounds, roundStatus } from "@/lib/training-rounds";

export default async function AdminReportsPage() {
  if (!(await requireAdmin(await auth()))) redirect("/dashboard");

  const [courses, quizzes, rounds] = await Promise.all([
    prisma.course.findMany({
      orderBy: { title: "asc" },
      select: { id: true, title: true },
    }),
    getQuizStats(),
    listRounds(),
  ]);
  const timeZone = getTimeZone();
  const now = new Date();
  const roundOptions = rounds.map((round) => ({
    id: round.id,
    label: roundStatus(round, now, timeZone) === "current" ? `${round.name} (current)` : round.name,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Progress reports</h2>
        <p className="mt-1 text-muted-foreground">
          Each learner's progress in each course they're enrolled in. Filter by the round they
          completed in, course, status, officer role, district or club, and export CSV for board
          packs.
        </p>
      </div>
      <ReportsAdmin courses={courses} rounds={roundOptions} timeZone={timeZone} />
      {quizzes.length > 0 ? (
        <section className="space-y-3" aria-labelledby="quiz-results-heading">
          <div>
            <h3 id="quiz-results-heading" className="text-lg font-semibold">
              Quiz results
            </h3>
            <p className="text-sm text-muted-foreground">
              Per quiz: how many learners tried it, how many passed, and how many attempts they
              needed. A low pass rate or many attempts per learner can mean a confusing question.
            </p>
          </div>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Course</TableHead>
                  <TableHead>Quiz</TableHead>
                  <TableHead className="text-right">Learners</TableHead>
                  <TableHead className="text-right">Passed</TableHead>
                  <TableHead className="text-right">Pass rate</TableHead>
                  <TableHead className="text-right">Attempts</TableHead>
                  <TableHead className="text-right">Attempts per learner</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {quizzes.map((quiz) => (
                  <TableRow key={quiz.lessonId}>
                    <TableCell>{quiz.courseTitle}</TableCell>
                    <TableCell>{quiz.lessonTitle}</TableCell>
                    <TableCell className="text-right">{quiz.learners}</TableCell>
                    <TableCell className="text-right">{quiz.passed}</TableCell>
                    <TableCell className="text-right">{formatRate(quiz.passRate)}</TableCell>
                    <TableCell className="text-right">{quiz.attempts}</TableCell>
                    <TableCell className="text-right">{quiz.attemptsPerLearner ?? "–"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
