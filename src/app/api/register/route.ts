import type { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";

const registerSchema = z.object({
  memberNumber: z.string().min(1, "Member number is required"),
  email: z.string().email("Valid email is required"),
  name: z.string().min(1, "Name is required"),
  clubNumber: z.string().optional(),
  district: z.string().optional(),
  officerRole: z.string().optional(),
  termLabel: z.string().optional(),
});

function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const data = registerSchema.parse(body);
    const email = data.email.toLowerCase();
    const adminEmails = getAdminEmails();
    const role: Role = adminEmails.includes(email) ? "ADMIN" : "LEARNER";

    const existingEmail = await prisma.user.findUnique({ where: { email } });
    if (existingEmail) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please sign in." },
        { status: 409 },
      );
    }

    const existingMember = await prisma.user.findUnique({
      where: { memberNumber: data.memberNumber },
    });
    if (existingMember) {
      return NextResponse.json(
        { error: "This member number is already registered." },
        { status: 409 },
      );
    }

    await prisma.user.create({
      data: {
        memberNumber: data.memberNumber,
        email,
        name: data.name,
        clubNumber: data.clubNumber || null,
        district: data.district || null,
        officerRole: data.officerRole || null,
        termLabel: data.termLabel || null,
        role,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }

    console.error("Registration error:", error);
    return NextResponse.json({ error: "Unable to create account." }, { status: 500 });
  }
}
