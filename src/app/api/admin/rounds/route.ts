import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { listRounds, roundInputSchema, roundSaveFailure, saveRound } from "@/lib/training-rounds";

export async function GET() {
  if (!(await requireAdmin(await auth()))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return NextResponse.json(await listRounds());
}

export async function POST(request: Request) {
  if (!(await requireAdmin(await auth()))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = roundInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Send a name, a first day and a last day." },
      { status: 400 },
    );
  }

  try {
    const result = await saveRound(parsed.data);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result.round, { status: 201 });
  } catch (error) {
    const failure = roundSaveFailure(error);
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
