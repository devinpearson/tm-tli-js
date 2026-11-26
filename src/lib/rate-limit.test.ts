import { describe, expect, test } from "bun:test";

import { createRateLimiter, RATE_LIMITS } from "./rate-limit";

const start = Date.parse("2026-11-26T00:00:00Z");
const MINUTE = 60 * 1000;

describe("createRateLimiter", () => {
  test("allows up to the limit, then refuses with the time left in the window", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 10 * MINUTE });

    expect(limiter.check("a", start)).toEqual({
      allowed: true,
      remaining: 2,
      retryAfterSeconds: 0,
    });
    expect(limiter.check("a", start + 1000).allowed).toBe(true);
    expect(limiter.check("a", start + 2000).remaining).toBe(0);
    expect(limiter.check("a", start + 4 * MINUTE)).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 6 * 60,
    });
  });

  test("counts each key on its own", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE });

    expect(limiter.check("a", start).allowed).toBe(true);
    expect(limiter.check("a", start).allowed).toBe(false);
    expect(limiter.check("b", start).allowed).toBe(true);
  });

  test("starts a new window once the old one has ended", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE });

    expect(limiter.check("a", start).allowed).toBe(true);
    expect(limiter.check("a", start + MINUTE - 1).allowed).toBe(false);
    expect(limiter.check("a", start + MINUTE).allowed).toBe(true);
  });

  test("refused requests do not extend the window", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE });

    limiter.check("a", start);
    for (let second = 1; second < 60; second += 1) {
      expect(limiter.check("a", start + second * 1000).allowed).toBe(false);
    }
    expect(limiter.check("a", start + MINUTE).allowed).toBe(true);
  });

  test("retry-after is at least one second", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE });

    limiter.check("a", start);
    expect(limiter.check("a", start + MINUTE - 1).retryAfterSeconds).toBe(1);
  });

  test("evicts expired keys so memory does not grow with every key ever seen", () => {
    const limiter = createRateLimiter({ limit: 5, windowMs: MINUTE });

    for (let i = 0; i < 500; i += 1) limiter.check(`ip-${i}`, start);
    expect(limiter.size()).toBe(500);

    limiter.check("later", start + MINUTE);
    expect(limiter.size()).toBe(1);
  });

  test("never tracks more than maxKeys, dropping the oldest live key when full", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE, maxKeys: 3 });

    for (let i = 0; i < 50; i += 1) {
      limiter.check(`ip-${i}`, start + i);
      expect(limiter.size()).toBeLessThanOrEqual(3);
    }
    // The newest keys are still counted; the oldest was forgotten.
    expect(limiter.check("ip-49", start + 60).allowed).toBe(false);
    expect(limiter.check("ip-0", start + 61).allowed).toBe(true);
  });

  test("a full map makes room by sweeping expired keys before dropping live ones", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: MINUTE, maxKeys: 2 });

    limiter.check("old", start);
    limiter.check("live", start + 30 * 1000);
    limiter.check("new", start + MINUTE + 1);

    expect(limiter.size()).toBe(2);
    expect(limiter.check("live", start + MINUTE + 2).allowed).toBe(false);
  });
});

describe("RATE_LIMITS", () => {
  test("the registration limit leaves room for the smoke test's three registrations", () => {
    expect(RATE_LIMITS.registerPerIp.limit).toBeGreaterThanOrEqual(3);
  });

  test("one address cannot use up the whole per-IP magic-link allowance", () => {
    expect(RATE_LIMITS.magicLinkPerEmail.limit).toBeLessThan(RATE_LIMITS.magicLinkPerIp.limit);
  });
});
