import { describe, expect, test } from "bun:test";

import { getClientIp } from "./client-ip";

function ip(headers: Record<string, string>): string {
  return getClientIp(new Headers(headers));
}

describe("getClientIp", () => {
  test("uses the only X-Forwarded-For entry", () => {
    expect(ip({ "x-forwarded-for": "203.0.113.7" })).toBe("203.0.113.7");
  });

  test("uses the right-most entry, which nginx appended, never the client-supplied left", () => {
    expect(ip({ "x-forwarded-for": "1.2.3.4, 10.0.0.1, 203.0.113.7" })).toBe("203.0.113.7");
    expect(ip({ "x-forwarded-for": "1.2.3.4,203.0.113.7" })).toBe("203.0.113.7");
  });

  test("a spoofed left-most entry does not change the key", () => {
    const honest = ip({ "x-forwarded-for": "203.0.113.7" });
    const spoofed = ip({ "x-forwarded-for": "198.51.100.99, 203.0.113.7" });
    expect(spoofed).toBe(honest);
  });

  test("prefers X-Forwarded-For over X-Real-IP", () => {
    expect(ip({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "198.51.100.1" })).toBe(
      "203.0.113.7",
    );
  });

  test("falls back to X-Real-IP", () => {
    expect(ip({ "x-real-ip": " 198.51.100.1 " })).toBe("198.51.100.1");
    expect(ip({ "x-forwarded-for": "1.2.3.4, ", "x-real-ip": "198.51.100.1" })).toBe(
      "198.51.100.1",
    );
  });

  test("normalises IPv6 case and IPv4-mapped addresses", () => {
    expect(ip({ "x-forwarded-for": "2001:DB8::1" })).toBe("2001:db8::1");
    expect(ip({ "x-forwarded-for": "::ffff:203.0.113.7" })).toBe("203.0.113.7");
  });

  test("puts callers with no usable address in one shared bucket", () => {
    expect(ip({})).toBe("unknown");
    expect(ip({ "x-forwarded-for": "not an ip" })).toBe("unknown");
    expect(ip({ "x-forwarded-for": "a".repeat(500) })).toBe("unknown");
  });
});
