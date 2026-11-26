import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";

import { listUploads } from "./storage";

/** GET /api/admin/uploads: every upload, newest first, with where each is used. */
export async function GET() {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return NextResponse.json({ uploads: await listUploads() });
}
