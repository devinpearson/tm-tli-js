import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const moduleSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  resourceUrl: z.string().optional(),
  resourceLabel: z.string().optional(),
  sortOrder: z.number().int().optional(),
});

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") {
    return null;
  }
  return session;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id: courseId } = await params;

  try {
    const body = await request.json();
    const data = moduleSchema.parse(body);
    const count = await prisma.module.count({ where: { courseId } });

    const moduleRecord = await prisma.module.create({
      data: {
        courseId,
        title: data.title,
        description: data.description?.trim() || null,
        resourceUrl: data.resourceUrl?.trim() || null,
        resourceLabel: data.resourceLabel?.trim() || null,
        sortOrder: data.sortOrder ?? count,
      },
    });

    return NextResponse.json(moduleRecord, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid module data" }, { status: 400 });
    }
    return NextResponse.json({ error: "Unable to create module" }, { status: 500 });
  }
}
