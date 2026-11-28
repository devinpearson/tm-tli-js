import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp } from "@/lib/client-ip";
import { getClub, resolveClubSelection } from "@/lib/clubs";
import { CONSENT_REQUIRED_MESSAGE, termsAcceptance } from "@/lib/legal";
import { logger } from "@/lib/logger";
import {
  CLUB_REQUIRED_MESSAGE,
  needsClub,
  validateAdditionalOfficerRoles,
} from "@/lib/officer-roles";
import { prisma } from "@/lib/prisma";
import { createRateLimiter, RATE_LIMITS } from "@/lib/rate-limit";
import { PENDING_REGISTRATION_CLEANUP_MS } from "@/lib/registration";

// Every attempt counts, valid or not, so the limit also slows anyone filling the pending table
// or sending confirmation emails to other people's addresses. In memory: see
// src/lib/rate-limit.ts.
const registerLimiter = createRateLimiter(RATE_LIMITS.registerPerIp);

const registerSchema = z.object({
  memberNumber: z.string().min(1, "Member number is required"),
  email: z.string().email("Valid email is required"),
  name: z.string().min(1, "Name is required"),
  clubNumber: z.string().max(20, "Club number is too long").optional(),
  // Only used when no club is chosen, or when club search is unavailable; otherwise the district
  // comes from the club.
  district: z.string().max(10, "District is too long").optional(),
  officerRole: z.string().optional(),
  // "Also hold another role?": further roles, checked by validateAdditionalOfficerRoles.
  additionalOfficerRoles: z.array(z.string().max(100)).max(20).optional(),
  termLabel: z.string().optional(),
  // The "I agree to the Terms of Use and have read the Privacy notice" checkbox. It's about the
  // request, not about who is registered, so refusing it doesn't break the uniform answers.
  acceptTerms: z.literal(true, CONSENT_REQUIRED_MESSAGE),
});

export async function POST(request: Request) {
  const rateLimit = registerLimiter.check(getClientIp(request.headers));
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many registration attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  try {
    const body = await request.json();
    const data = registerSchema.parse(body);
    const email = data.email.toLowerCase();
    const now = Date.now();

    // A club, when given, must be a real one: its district, division and area come from the
    // Toastmasters reports API (src/lib/clubs.ts). This answer is about the club, not about who
    // is registered, so it can differ. If the API is down the number is kept as typed.
    // About the request, not who is registered, so it may answer differently.
    const officerRole = data.officerRole?.trim() || null;
    const additional = validateAdditionalOfficerRoles(
      officerRole,
      data.additionalOfficerRoles ?? [],
    );
    if (!additional.ok) {
      return NextResponse.json({ error: additional.error }, { status: 400 });
    }
    // Club officers say which club (backlog 9.1). About the request, so it may answer differently.
    if (
      needsClub({ officerRole, additionalOfficerRoles: additional.value }) &&
      !data.clubNumber?.trim()
    ) {
      return NextResponse.json({ error: CLUB_REQUIRED_MESSAGE }, { status: 400 });
    }

    const club = await resolveClubSelection(
      { clubNumber: data.clubNumber, district: data.district },
      getClub,
    );
    if (!club.ok) {
      return NextResponse.json({ error: club.error }, { status: 400 });
    }

    // Nothing here depends on whether the email or member number is already registered, so the
    // answer can't be used to find out. Existing accounts get a sign-in link instead; a member
    // number that belongs to someone else is explained in the email (src/lib/registration.ts).
    const existingAccount = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (!existingAccount) {
      const details = {
        memberNumber: data.memberNumber.trim(),
        name: data.name.trim(),
        ...club.fields,
        officerRole,
        additionalOfficerRoles: additional.value,
        termLabel: data.termLabel?.trim() || null,
        // Copied to the User when the emailed link is used (createUser in src/lib/auth.ts).
        ...termsAcceptance(new Date(now)),
      };
      await prisma.$transaction([
        prisma.pendingRegistration.deleteMany({
          where: { updatedAt: { lt: new Date(now - PENDING_REGISTRATION_CLEANUP_MS) } },
        }),
        // Registering again replaces the details and restarts the 24 hours.
        prisma.pendingRegistration.upsert({
          where: { email },
          create: { email, ...details },
          update: details,
        }),
      ]);
      logger.info("Registration pending", {
        route: "/api/register",
        clubNumber: details.clubNumber ?? null,
      });
    }

    return NextResponse.json({
      success: true,
      message: "Check your email for a link to confirm your address and finish registering.",
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      );
    }

    logger.error("Registration failed", { route: "/api/register", method: "POST", error });
    return NextResponse.json({ error: "Unable to create account." }, { status: 500 });
  }
}
