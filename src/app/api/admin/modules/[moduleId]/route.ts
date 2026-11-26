import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const moduleSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  resourceUrl: z.string().nullable().optional(),
  resourceLabel: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "ADMIN") {
    return null;
  }
  return session;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { moduleId } = await params;

  try {
    const body = await request.json();
    const data = moduleSchema.parse(body);

    const moduleRecord = await prisma.module.update({
      where: { id: moduleId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined
          ? { description: data.description?.trim() || null }
          : {}),
        ...(data.resourceUrl !== undefined
          ? { resourceUrl: data.resourceUrl?.trim() || null }
          : {}),
        ...(data.resourceLabel !== undefined
          ? { resourceLabel: data.resourceLabel?.trim() || null }
          : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
      },
    });

    return NextResponse.json(moduleRecord);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid module data" }, { status: 400 });
    }
    return NextResponse.json({ error: "Unable to update module" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { moduleId } = await params;
  await prisma.module.delete({ where: { id: moduleId } });
  return NextResponse.json({ success: true });
}
