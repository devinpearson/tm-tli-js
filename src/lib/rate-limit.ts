/**
 * In-memory fixed-window rate limiter.
 *
 * The state lives in this process, which is enough because TLI runs as one container
 * (deploy/compose.yml). It resets on every deploy or restart, and it would undercount if the app
 * were ever scaled to several instances: move the counters to PostgreSQL or Redis before doing that.
 *
 * Pure apart from the Map it owns: callers pass `now` (milliseconds), so tests need no timers.
 */

export type RateLimitOptions = {
  /** Requests allowed per key in one window. */
  limit: number;
  windowMs: number;
  /** Upper bound on tracked keys, so a flood of distinct keys cannot grow memory without limit. */
  maxKeys?: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  /** Whole seconds until the key's window ends; 0 when allowed. */
  retryAfterSeconds: number;
};

export type RateLimiter = {
  /** Counts one request for `key` and says whether it is within the limit. */
  check(key: string, now?: number): RateLimitResult;
  /** Number of keys currently tracked (for tests and diagnostics). */
  size(): number;
};

type Entry = { count: number; resetAt: number };

const DEFAULT_MAX_KEYS = 10_000;

export function createRateLimiter(options: RateLimitOptions): RateLimiter {
  const { limit, windowMs } = options;
  const maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS;
  const entries = new Map<string, Entry>();
  let nextSweepAt = 0;

  function sweep(now: number) {
    for (const [key, entry] of entries) {
      if (entry.resetAt <= now) entries.delete(key);
    }
    nextSweepAt = now + windowMs;
  }

  return {
    check(key, now = Date.now()) {
      // Expired entries go at most once per window, or sooner when the map is full.
      if (now >= nextSweepAt || entries.size >= maxKeys) sweep(now);

      let entry = entries.get(key);
      if (!entry || entry.resetAt <= now) {
        if (!entry && entries.size >= maxKeys) {
          // Still full of live windows: drop the oldest key (Maps iterate in insertion order).
          // An attacker rotating keys can push out a real one, but memory stays bounded.
          const oldest = entries.keys().next().value;
          if (oldest !== undefined) entries.delete(oldest);
        }
        entry = { count: 0, resetAt: now + windowMs };
        // Re-insert so insertion order follows window start.
        entries.delete(key);
        entries.set(key, entry);
      }

      entry.count += 1;
      if (entry.count > limit) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
        };
      }
      return { allowed: true, remaining: limit - entry.count, retryAfterSeconds: 0 };
    },
    size() {
      return entries.size;
    },
  };
}

const MINUTE = 60 * 1000;

/** The limits in one place. Shared venue Wi-Fi puts a whole training room behind one IP. */
export const RATE_LIMITS = {
  /**
   * POST /api/register, per client IP. High enough for a room of officers registering together
   * on one venue network at an in-person training session.
   */
  registerPerIp: { limit: 40, windowMs: 60 * MINUTE },
  /** Magic-link requests, per email address: protects one inbox from being flooded. */
  magicLinkPerEmail: { limit: 5, windowMs: 15 * MINUTE },
  /** Magic-link requests, per client IP: protects many inboxes from one sender. */
  magicLinkPerIp: { limit: 20, windowMs: 15 * MINUTE },
} satisfies Record<string, RateLimitOptions>;
