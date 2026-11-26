import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { questionInclude, questionSchema } from "@/lib/quiz-schema";

/**
 * PUT /api/admin/questions/[questionId]: saves the whole question (prompt, explanation, single or
 * multiple answers, and its options in order). Options sent with an `id` of this question are
 * updated in place, so earlier attempts still point at them; options left out are deleted;
 * options without an id are added. The question must stay valid (see questionProblem).
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ questionId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { questionId } = await params;

  const parsed = questionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid question" },
      { status: 400 },
    );
  }
  const input = parsed.data;

  const question = await prisma.$transaction(async (tx) => {
    const existing = await tx.quizQuestion.findUnique({
      where: { id: questionId },
      include: { options: { select: { id: true } } },
    });
    if (!existing) return null;
    const ownIds = new Set(existing.options.map((option) => option.id));
    const keptIds = new Set(
      input.options.flatMap((option) => (option.id && ownIds.has(option.id) ? [option.id] : [])),
    );

    await tx.quizOption.deleteMany({
      where: { questionId, id: { notIn: [...keptIds] } },
    });
    for (const [sortOrder, option] of input.options.entries()) {
      if (option.id && keptIds.has(option.id)) {
        await tx.quizOption.update({
          where: { id: option.id },
          data: { text: option.text, correct: option.correct, sortOrder },
        });
      } else {
        await tx.quizOption.create({
          data: { questionId, text: option.text, correct: option.correct, sortOrder },
        });
      }
    }
    return tx.quizQuestion.update({
      where: { id: questionId },
      data: {
        prompt: input.prompt,
        explanation: input.explanation?.trim() || null,
        allowMultiple: input.allowMultiple,
      },
      include: questionInclude,
    });
  });

  if (!question) {
    return NextResponse.json({ error: "This question no longer exists." }, { status: 404 });
  }
  return NextResponse.json(question);
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ questionId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { questionId } = await params;
  // deleteMany: a question already deleted (in another tab) is not an error. Options cascade.
  await prisma.quizQuestion.deleteMany({ where: { id: questionId } });
  return NextResponse.json({ success: true });
}
