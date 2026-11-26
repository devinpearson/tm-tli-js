import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  MAX_QUIZ_QUESTIONS,
  NEW_QUESTION,
  questionInclude,
  questionSchema,
} from "@/lib/quiz-schema";

/**
 * POST /api/admin/lessons/[lessonId]/questions: adds a question at the end of a quiz. With no
 * body it adds a placeholder question (two options, the first correct) for the editor to fill in;
 * otherwise the body is the whole question, validated like PUT /api/admin/questions/[id].
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ lessonId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { lessonId } = await params;

  const raw = await request.text();
  let input = NEW_QUESTION;
  if (raw.trim()) {
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "Send the question as JSON." }, { status: 400 });
    }
    const parsed = questionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid question" },
        { status: 400 },
      );
    }
    input = parsed.data;
  }

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { type: true, _count: { select: { questions: true } } },
  });
  if (!lesson) {
    return NextResponse.json({ error: "This lesson no longer exists." }, { status: 404 });
  }
  if (lesson.type !== "QUIZ") {
    return NextResponse.json({ error: "Only quiz lessons have questions." }, { status: 400 });
  }
  if (lesson._count.questions >= MAX_QUIZ_QUESTIONS) {
    return NextResponse.json(
      { error: `A quiz can have at most ${MAX_QUIZ_QUESTIONS} questions.` },
      { status: 400 },
    );
  }

  const last = await prisma.quizQuestion.aggregate({
    where: { lessonId },
    _max: { sortOrder: true },
  });
  const question = await prisma.quizQuestion.create({
    data: {
      lessonId,
      prompt: input.prompt,
      explanation: input.explanation?.trim() || null,
      allowMultiple: input.allowMultiple,
      sortOrder: (last._max.sortOrder ?? -1) + 1,
      options: {
        create: input.options.map((option, index) => ({
          text: option.text,
          correct: option.correct,
          sortOrder: index,
        })),
      },
    },
    include: questionInclude,
  });
  return NextResponse.json(question, { status: 201 });
}
