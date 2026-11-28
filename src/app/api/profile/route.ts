import type { User } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/lib/auth";
import { getClub, resolveClubSelection } from "@/lib/clubs";
import { logger } from "@/lib/logger";
import { validateAdditionalOfficerRoles } from "@/lib/officer-roles";
import { prisma } from "@/lib/prisma";

const profileSchema = z.object({
  name: z.string().trim().min(1),
  clubNumber: z.string().max(20).optional(),
  // Only used when no club is chosen, or when club search is unavailable; otherwise the district
  // comes from the club.
  district: z.string().max(10).optional(),
  officerRole: z.string().optional(),
  // Further roles ("Also hold another role?"). Left as they are when absent, unless the main role
  // is cleared, which clears them too.
  additionalOfficerRoles: z.array(z.string().max(100)).max(20).optional(),
  termLabel: z.string().optional(),
  // Reminder emails about unfinished courses (src/lib/reminders.ts). Left as it is when absent.
  emailReminders: z.boolean().optional(),
});

function profileJson(user: User) {
  return {
    memberNumber: user.memberNumber,
    name: user.name,
    email: user.email,
    clubNumber: user.clubNumber ?? "",
    clubName: user.clubName ?? "",
    district: user.district ?? "",
    division: user.division ?? "",
    area: user.area ?? "",
    officerRole: user.officerRole ?? "",
    additionalOfficerRoles: user.additionalOfficerRoles,
    termLabel: user.termLabel ?? "",
    emailReminders: user.emailReminders,
    role: user.role,
  };
}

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

  return NextResponse.json(profileJson(user));
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const data = profileSchema.parse(body);

    const current = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        clubNumber: true,
        clubName: true,
        district: true,
        division: true,
        area: true,
        additionalOfficerRoles: true,
      },
    });
    if (!current) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Same rules as registration (src/lib/clubs.ts): a new club must exist; an unchanged one is
    // kept even when it can't be checked, so editing your name never fails over your club.
    const officerRole = data.officerRole?.trim() || null;
    const additional = validateAdditionalOfficerRoles(
      officerRole,
      data.additionalOfficerRoles ?? (officerRole ? current.additionalOfficerRoles : []),
    );
    if (!additional.ok) {
      return NextResponse.json({ error: additional.error }, { status: 400 });
    }

    const club = await resolveClubSelection(
      { clubNumber: data.clubNumber, district: data.district },
      getClub,
      current,
    );
    if (!club.ok) {
      return NextResponse.json({ error: club.error }, { status: 400 });
    }

    const user = await prisma.user.update({
      where: { id: session.user.id },
      data: {
        name: data.name,
        ...club.fields,
        officerRole,
        additionalOfficerRoles: additional.value,
        termLabel: data.termLabel || null,
        ...(data.emailReminders === undefined ? {} : { emailReminders: data.emailReminders }),
        // Saving the profile confirms the role shown on it (backlog 8.1: "Still Club Secretary?").
        roleConfirmedAt: new Date(),
      },
    });

    return NextResponse.json(profileJson(user));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid profile data" }, { status: 400 });
    }
    logger.error("Profile update failed", {
      route: "/api/profile",
      method: "PATCH",
      userId: session.user.id,
      error,
    });
    return NextResponse.json({ error: "Unable to update profile" }, { status: 500 });
  }
}
