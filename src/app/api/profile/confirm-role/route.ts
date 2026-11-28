import { NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * "Yes, still Club Secretary" on the dashboard (backlog 8.1): records that the signed-in officer
 * confirmed their role, so the question isn't asked again this round.
 */
export async function POST() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await prisma.user.update({
    where: { id: session.user.id },
    data: { roleConfirmedAt: new Date() },
  });
  return NextResponse.json({ ok: true });
}
