import { logger } from "@/lib/logger";
import {
  renderUnsubscribePage,
  type UnsubscribePageState,
  verifyUnsubscribeToken,
} from "@/lib/unsubscribe";

/**
 * /unsubscribe?token=… from reminder emails (src/lib/unsubscribe.ts). Public: the signed token is
 * the authorisation. A route handler rather than a page so one URL serves both:
 *
 * - GET: a confirmation page with a button. It changes nothing, so link scanners that open every
 *   link in an email can't unsubscribe anyone.
 * - POST: turns reminders off. The page's button posts here, and so do mail clients' own
 *   unsubscribe buttons (List-Unsubscribe-Post: List-Unsubscribe=One-Click, RFC 8058).
 */

export const dynamic = "force-dynamic";

function page(state: UnsubscribePageState, token?: string) {
  const html = renderUnsubscribePage(state, { token, profileUrl: "/profile" });
  return new Response(html, {
    status: state === "invalid" ? 400 : 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  return verifyUnsubscribeToken(token) ? page("confirm", token ?? "") : page("invalid");
}

export async function POST(request: Request) {
  let token = new URL(request.url).searchParams.get("token");
  if (!token) {
    // A form that put the token in the body instead of the URL.
    const form = await request.formData().catch(() => null);
    const value = form?.get("token");
    token = typeof value === "string" ? value : null;
  }

  const userId = verifyUnsubscribeToken(token);
  if (!userId) return page("invalid");

  try {
    const { prisma } = await import("@/lib/prisma");
    // updateMany: a deleted account is not an error, the answer is the same.
    await prisma.user.updateMany({ where: { id: userId }, data: { emailReminders: false } });
  } catch (error) {
    logger.error("Unsubscribe failed", { route: "/unsubscribe", method: "POST", userId, error });
    return new Response("Something went wrong. Please try again.", { status: 500 });
  }
  logger.info("Reminders turned off by unsubscribe", { route: "/unsubscribe", userId });
  return page("done");
}
