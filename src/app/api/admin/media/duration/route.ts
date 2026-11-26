import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin";
import { auth } from "@/lib/auth";
import { parseVimeoOEmbed, vimeoOEmbedUrl } from "@/lib/course-editing";
import { parseVimeoId } from "@/lib/lesson-media";

const TIMEOUT_MS = 8000;

/**
 * GET /api/admin/media/duration?vimeo=<link or ID>: a Vimeo video's length from Vimeo's oEmbed
 * endpoint, so the editor can fill in the lesson duration. YouTube and MP4 lengths are read in the
 * browser (the YouTube player API and video metadata), so they don't come through here.
 *
 * Answers `{ durationSeconds }`, or `{ error }` with a reason the admin can act on.
 */
export async function GET(request: Request) {
  const admin = await requireAdmin(await auth());
  if (!admin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const input = new URL(request.url).searchParams.get("vimeo") ?? "";
  const vimeoId = parseVimeoId(input);
  // Only ever fetches vimeo.com with a numeric ID, so this can't be pointed at another host.
  const oEmbedUrl = vimeoId ? vimeoOEmbedUrl(vimeoId) : null;
  if (!vimeoId || !oEmbedUrl) {
    return NextResponse.json({ error: "That isn't a Vimeo video link or ID." }, { status: 400 });
  }

  let response: Response;
  try {
    response = await fetch(oEmbedUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { error: "Vimeo didn't answer in time. Enter the duration by hand." },
      { status: 502 },
    );
  }

  if (response.status === 403 || response.status === 404) {
    return NextResponse.json(
      {
        error:
          "Vimeo wouldn't describe this video: check the ID, and that the video allows embedding (private videos and some domain-restricted videos can't be read). Enter the duration by hand.",
      },
      { status: 422 },
    );
  }
  if (!response.ok) {
    return NextResponse.json(
      { error: `Vimeo answered with an error (${response.status}). Enter the duration by hand.` },
      { status: 502 },
    );
  }

  const durationSeconds = parseVimeoOEmbed(await response.json().catch(() => null));
  if (!durationSeconds) {
    return NextResponse.json(
      { error: "Vimeo didn't give this video's length. Enter the duration by hand." },
      { status: 422 },
    );
  }

  return NextResponse.json({ vimeoId, durationSeconds });
}
