import { NextResponse } from "next/server";
import { z } from "zod";

import { AUDIT_ACTIONS, personLabel, recordAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { accountDeletionSummary, DELETION_MESSAGES, deletionConfirmed } from "@/lib/legal";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const deleteSchema = z.object({ confirmEmail: z.string().max(320).optional() });

// Auth.js session cookies (chunked as .0, .1, … when large), with and without the __Secure-
// prefix it uses over https.
const SESSION_COOKIE = /^(__Secure-)?authjs\.session-token(\.\d+)?$/;

/**
 * "Delete my account" on the profile page. Deletes the User; its progress, quiz attempts,
 * completions (so certificate verify links stop working) and sign-in records go with it through
 * the schema's cascades. Audit entries the person wrote as an admin keep the name they were
 * written with, and uploads they made stay, without an uploader. The deletion itself is logged.
 */
export async function DELETE(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let confirmEmail: string | undefined;
  try {
    confirmEmail = deleteSchema.parse(await request.json()).confirmEmail;
  } catch {
    return NextResponse.json({ error: DELETION_MESSAGES.wrongConfirmation }, { status: 400 });
  }

  // Count and delete together so the last two admins can't both delete themselves.
  const result = await prisma.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          memberNumber: true,
          role: true,
          _count: { select: { completions: true } },
        },
      });
      if (!user) return { status: 404 as const };
      if (!deletionConfirmed(confirmEmail, user.email)) return { status: 400 as const };

      if (user.role === "ADMIN") {
        const adminCount = await tx.user.count({ where: { role: "ADMIN" } });
        if (adminCount <= 1) return { status: 409 as const };
      }

      await recordAudit(tx, {
        actor: user,
        action: AUDIT_ACTIONS.accountDelete,
        targetUserId: user.id,
        summary: accountDeletionSummary({
          person: personLabel(user),
          memberNumber: user.memberNumber,
          completions: user._count.completions,
        }),
      });
      await tx.user.delete({ where: { id: user.id } });
      return { status: 200 as const };
    },
    { isolationLevel: "Serializable" },
  );

  if (result.status === 404) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }
  if (result.status === 400) {
    return NextResponse.json({ error: DELETION_MESSAGES.wrongConfirmation }, { status: 400 });
  }
  if (result.status === 409) {
    logger.info("Account deletion refused: last admin", { route: "/api/account", userId });
    return NextResponse.json({ error: DELETION_MESSAGES.lastAdmin }, { status: 409 });
  }

  logger.info("Account deleted", { route: "/api/account", method: "DELETE", userId });

  // Sign the browser out here too, in case the client's signOut() call never runs.
  const response = NextResponse.json({ success: true });
  const names = new Set(["authjs.session-token", "__Secure-authjs.session-token"]);
  for (const cookie of (request.headers.get("cookie") ?? "").split(";")) {
    const name = cookie.split("=")[0]?.trim();
    if (name && SESSION_COOKIE.test(name)) names.add(name);
  }
  for (const name of names) {
    response.cookies.set(name, "", {
      path: "/",
      maxAge: 0,
      httpOnly: true,
      sameSite: "lax",
      secure: name.startsWith("__Secure-"),
    });
  }
  return response;
}
