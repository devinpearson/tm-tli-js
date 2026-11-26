import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isBlankOrSafeUrl, safeUrlError } from "@/lib/safe-url";

const moduleSchema = z.object({
  title: z.string().min(1, "Module title is required").optional(),
  description: z.string().nullable().optional(),
  resourceUrl: z
    .string()
    .trim()
    .refine(isBlankOrSafeUrl, safeUrlError("File URL"))
    .nullable()
    .optional(),
  resourceLabel: z.string().nullable().optional(),
  sortOrder: z.number().int().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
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
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid module data" },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: "Unable to update module" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { moduleId } = await params;
  await prisma.module.delete({ where: { id: moduleId } });
  return NextResponse.json({ success: true });
}
