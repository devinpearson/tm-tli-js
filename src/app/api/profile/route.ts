import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const profileSchema = z.object({
  name: z.string().min(1),
  clubNumber: z.string().optional(),
  district: z.string().optional(),
  officerRole: z.string().optional(),
  termLabel: z.string().optional(),
});

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({
    memberNumber: user.memberNumber,
    name: user.name,
    email: user.email,
    clubNumber: user.clubNumber ?? "",
    district: user.district ?? "",
    officerRole: user.officerRole ?? "",
    termLabel: user.termLabel ?? "",
    role: user.role,
  });
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const data = profileSchema.parse(body);

    const user = await prisma.user.update({
      where: { id: session.user.id },
      data: {
        name: data.name,
        clubNumber: data.clubNumber || null,
        district: data.district || null,
        officerRole: data.officerRole || null,
        termLabel: data.termLabel || null,
      },
    });

    return NextResponse.json({
      memberNumber: user.memberNumber,
      name: user.name,
      email: user.email,
      clubNumber: user.clubNumber ?? "",
      district: user.district ?? "",
      officerRole: user.officerRole ?? "",
      termLabel: user.termLabel ?? "",
      role: user.role,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid profile data" }, { status: 400 });
    }
    return NextResponse.json({ error: "Unable to update profile" }, { status: 500 });
  }
}
