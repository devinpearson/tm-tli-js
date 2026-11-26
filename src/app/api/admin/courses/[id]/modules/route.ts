import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isBlankOrSafeUrl, safeUrlError } from "@/lib/safe-url";

const moduleSchema = z.object({
  title: z.string().min(1, "Module title is required"),
  description: z.string().optional(),
  resourceUrl: z.string().trim().refine(isBlankOrSafeUrl, safeUrlError("File URL")).optional(),
  resourceLabel: z.string().optional(),
  sortOrder: z.number().int().optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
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
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid module data" },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: "Unable to create module" }, { status: 500 });
  }
}
