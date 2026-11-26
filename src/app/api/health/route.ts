import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

// Probed by Docker, the deploy workflow and the server's monitoring; checks the database too.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok" });
  } catch (error) {
    logger.error("Health check: database unreachable", { route: "/api/health", error });
    return NextResponse.json({ status: "error", database: "unreachable" }, { status: 503 });
  }
}
