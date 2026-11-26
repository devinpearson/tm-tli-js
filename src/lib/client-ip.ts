/**
 * The client's IP address, for rate limiting.
 *
 * The app is only reachable through one nginx on the same host (deploy/compose.yml publishes it on
 * loopback), and nginx sets `X-Forwarded-For $proxy_add_x_forwarded_for` and
 * `X-Real-IP $remote_addr`. nginx appends the address it saw to whatever the client sent, so only
 * the RIGHT-most X-Forwarded-For entry is trustworthy: everything to its left is client-controlled
 * and must never be used as a key. With no proxy in front (dev, the smoke test) Next.js fills
 * X-Forwarded-For with the socket address itself.
 *
 * If a second proxy or a CDN is ever put in front, this must skip that many entries from the right.
 */

const UNKNOWN_CLIENT = "unknown";
const MAX_IP_LENGTH = 45; // the longest textual IPv6 address

type HeaderSource = { get(name: string): string | null };

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toLowerCase();
  if (!trimmed || trimmed.length > MAX_IP_LENGTH) return null;
  // Addresses only: no spaces or other characters that would let a header smuggle a second key.
  if (!/^[0-9a-f.:]+$/.test(trimmed)) return null;
  // An IPv4 client on a dual-stack socket is the same client.
  return trimmed.startsWith("::ffff:") && trimmed.includes(".") ? trimmed.slice(7) : trimmed;
}

export function getClientIp(headers: HeaderSource): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const entries = forwardedFor.split(",");
    const rightMost = clean(entries[entries.length - 1]);
    if (rightMost) return rightMost;
  }
  // All unidentified callers share one bucket, which fails closed rather than unlimited.
  return clean(headers.get("x-real-ip")) ?? UNKNOWN_CLIENT;
}
