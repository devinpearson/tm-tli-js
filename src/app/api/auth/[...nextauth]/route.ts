import type { NextRequest } from "next/server";

import { handlers } from "@/lib/auth";
import { getClientIp } from "@/lib/client-ip";
import { createRateLimiter, RATE_LIMITS } from "@/lib/rate-limit";

export const { GET } = handlers;

// Magic-link requests send email, so they are limited per address (one inbox cannot be flooded)
// and per client IP (one sender cannot reach many inboxes). In memory: see src/lib/rate-limit.ts.
const emailLimiter = createRateLimiter(RATE_LIMITS.magicLinkPerEmail);
const ipLimiter = createRateLimiter(RATE_LIMITS.magicLinkPerIp);

const EMAIL_SIGN_IN_PATH = "/api/auth/signin/email";
const MAX_EMAIL_LENGTH = 320;

/** The address Auth.js will mail, read from a clone so the original body is left for Auth.js. */
async function readEmail(request: NextRequest): Promise<string | null> {
  try {
    const email = (await request.clone().formData()).get("email");
    if (typeof email !== "string") return null;
    const normalized = email.trim().toLowerCase();
    return normalized && normalized.length <= MAX_EMAIL_LENGTH ? normalized : null;
  } catch {
    return null;
  }
}

/** The public origin: request.url is the container's own address behind nginx. */
function publicOrigin(request: NextRequest): string {
  const configured = process.env.AUTH_URL;
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through to the request
    }
  }
  return request.nextUrl.origin;
}

function tooManyRequests(request: NextRequest, retryAfterSeconds: number): Response {
  const url = `${publicOrigin(request)}/login?error=RateLimit`;
  const headers = { "Retry-After": String(retryAfterSeconds) };

  // next-auth/react's signIn() sends this header, reads `url` from the JSON body and returns its
  // `error` query parameter to the caller along with the status.
  if (request.headers.get("x-auth-return-redirect")) {
    return Response.json(
      { url, error: "Too many sign-in attempts. Please try again later." },
      { status: 429, headers },
    );
  }
  // A plain form post: back to the login page, as Auth.js does for its own errors.
  return new Response(null, { status: 303, headers: { ...headers, Location: url } });
}

export async function POST(request: NextRequest): Promise<Response> {
  if (request.nextUrl.pathname === EMAIL_SIGN_IN_PATH) {
    const byIp = ipLimiter.check(getClientIp(request.headers));
    if (!byIp.allowed) return tooManyRequests(request, byIp.retryAfterSeconds);

    const email = await readEmail(request);
    if (email) {
      const byEmail = emailLimiter.check(email);
      if (!byEmail.allowed) return tooManyRequests(request, byEmail.retryAfterSeconds);
    }
  }

  return handlers.POST(request);
}
