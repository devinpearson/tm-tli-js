import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") {
    return null;
  }
  return session;
}

export async function GET() {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const users = await prisma.user.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      memberNumber: true,
      clubNumber: true,
      district: true,
      officerRole: true,
      termLabel: true,
      role: true,
      createdAt: true,
    },
  });

  return NextResponse.json(users);
}

const roleSchema = z.object({
  role: z.enum(["LEARNER", "ADMIN"]),
});

export async function PATCH(request: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { userId, ...data } = body;
    const parsed = roleSchema.parse(data);

    if (!userId || typeof userId !== "string") {
      return NextResponse.json({ error: "userId is required" }, { status: 400 });
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: { role: parsed.role },
    });

    return NextResponse.json(user);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid role data" }, { status: 400 });
    }
    return NextResponse.json({ error: "Unable to update user" }, { status: 500 });
  }
}
