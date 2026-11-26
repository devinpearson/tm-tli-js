import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";

// Probed by Docker, the deploy workflow and the server's monitoring; checks the database too.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok" });
  } catch (error) {
    console.error("[health] database check failed", error);
    return NextResponse.json({ status: "error", database: "unreachable" }, { status: 503 });
  }
}
