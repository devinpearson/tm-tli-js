import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { getAppOrigin } from "@/lib/certificates";
import { previewAnnouncement, sendCourseAnnouncement } from "@/lib/course-announcement";
import { logger } from "@/lib/logger";

const log = logger.child({ route: "/api/admin/courses/[id]/announce" });

type Params = { params: Promise<{ id: string }> };

/** The announcement email the first learner would get, and how many would get it (backlog 9.6). */
export async function GET(_request: Request, { params }: Params) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const preview = await previewAnnouncement(id, admin, await getAppOrigin());
  if (!preview) return NextResponse.json({ error: "Course not found." }, { status: 404 });
  return NextResponse.json(preview);
}

const STATUS = {
  not_found: 404,
  sender_missing: 403,
  no_roles: 409,
  draft: 409,
  announced: 409,
  no_recipients: 409,
  send_failed: 502,
} as const;

/** Emails the course's target roles once. */
export async function POST(_request: Request, { params }: Params) {
  const admin = await requireAdmin(await auth());
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  try {
    const result = await sendCourseAnnouncement({
      courseId: id,
      sender: admin,
      origin: await getAppOrigin(),
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: STATUS[result.reason] });
    }
    log.info("Course announced", { courseId: id, sent: result.sent, failed: result.failed });
    return NextResponse.json(result);
  } catch (error) {
    log.error("Announcing a course failed", { courseId: id, error });
    return NextResponse.json({ error: "Unable to send the announcement." }, { status: 500 });
  }
}
