import { describe, expect, test } from "bun:test";

import {
  createLogger,
  formatJson,
  formatPretty,
  type LogLevel,
  loggerOptionsFromEnv,
  REDACTED,
  sanitize,
  scrubString,
  serializeError,
} from "./logger";

const time = new Date("2026-11-26T08:00:00.000Z");

function capture(level: LogLevel = "debug", format: "json" | "pretty" = "json") {
  const lines: { line: string; level: LogLevel }[] = [];
  const log = createLogger({
    level,
    format,
    now: () => time,
    write: (line, lineLevel) => lines.push({ line, level: lineLevel }),
  });
  return { log, lines };
}

describe("formatJson", () => {
  test("one line with time, level, msg and fields", () => {
    const line = formatJson("info", "Completion recorded", { userId: "u1", durationMs: 12 }, time);
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({
      time: "2026-11-26T08:00:00.000Z",
      level: "info",
      msg: "Completion recorded",
      userId: "u1",
      durationMs: 12,
    });
  });

  test("fields cannot replace time, level or msg", () => {
    const parsed = JSON.parse(formatJson("warn", "real", { level: "debug", msg: "fake" }, time));
    expect(parsed.level).toBe("warn");
    expect(parsed.msg).toBe("real");
  });

  test("errors become name, message and stack, with the digest", () => {
    const error = Object.assign(new Error("boom"), { digest: "123456" });
    const parsed = JSON.parse(formatJson("error", "Request failed", { error }, time));
    expect(parsed.error.name).toBe("Error");
    expect(parsed.error.message).toBe("boom");
    expect(parsed.error.stack).toContain("boom");
    expect(parsed.error.digest).toBe("123456");
  });
});

describe("redaction", () => {
  test("sensitive keys are redacted at any depth", () => {
    const clean = sanitize({
      password: "hunter2",
      user: { email: "a@b.co", id: "u1" },
      headers: { Authorization: "Bearer abc", cookie: "session=1" },
      AUTH_SECRET: "s",
      csrfToken: "t",
      apiKey: "k",
    }) as Record<string, unknown>;
    expect(clean.password).toBe(REDACTED);
    expect(clean.user).toEqual({ email: REDACTED, id: "u1" });
    expect(clean.headers).toEqual({ Authorization: REDACTED, cookie: REDACTED });
    expect(clean.AUTH_SECRET).toBe(REDACTED);
    expect(clean.csrfToken).toBe(REDACTED);
    expect(clean.apiKey).toBe(REDACTED);
  });

  test("magic-link URLs lose their token and email, wherever they appear", () => {
    const link =
      "https://tli.example.com/api/auth/callback/email?callbackUrl=%2Fdashboard&token=abc123def&email=jo%40example.com";
    const scrubbed = scrubString(`Sign in: ${link}`);
    expect(scrubbed).not.toContain("abc123def");
    expect(scrubbed).not.toContain("jo%40example.com");
    expect(scrubbed).toContain(`token=${REDACTED}`);
    expect(scrubbed).toContain("https://tli.example.com/api/auth/callback/email?");

    const { log, lines } = capture();
    log.error(`Failed ${link}`, { link, nested: { list: [link] }, error: new Error(link) });
    for (const { line } of lines) expect(line).not.toContain("abc123def");
  });

  test("email addresses, bearer tokens and URL credentials in text are removed", () => {
    expect(scrubString("Unique constraint failed for jo.smith+x@example.co.za")).toBe(
      `Unique constraint failed for ${REDACTED}`,
    );
    expect(scrubString("Authorization: Bearer abc.def-ghi")).toBe(
      `Authorization: Bearer ${REDACTED}`,
    );
    expect(scrubString("connect smtp://user:pa55@smtp.example.com:587 failed")).toBe(
      `connect smtp://${REDACTED}@smtp.example.com:587 failed`,
    );
  });

  test("ids, counts and routes are kept", () => {
    expect(sanitize({ userId: "cuid1", sent: 3, route: "/api/progress", ok: true })).toEqual({
      userId: "cuid1",
      sent: 3,
      route: "/api/progress",
      ok: true,
    });
  });
});

describe("sanitize", () => {
  test("handles cycles, dates, bigints and functions", () => {
    const value: Record<string, unknown> = { when: time, big: BigInt(5), fn: () => 1 };
    value.self = value;
    expect(sanitize(value)).toEqual({
      when: "2026-11-26T08:00:00.000Z",
      big: "5",
      self: "[circular]",
    });
  });

  test("non-Error throwables are described", () => {
    expect(serializeError("plain")).toEqual({ name: "NonError", message: "plain" });
  });

  test("error causes are included", () => {
    const error = new Error("outer", { cause: new Error("inner") });
    expect((serializeError(error).cause as { message: string }).message).toBe("inner");
  });
});

describe("createLogger", () => {
  test("drops entries below the level and routes warn/error separately", () => {
    const { log, lines } = capture("info");
    log.debug("hidden");
    log.info("shown");
    log.error("bad");
    expect(lines.map((l) => [JSON.parse(l.line).msg, l.level])).toEqual([
      ["shown", "info"],
      ["bad", "error"],
    ]);
  });

  test("child loggers bind fields; call fields win", () => {
    const { log, lines } = capture();
    const child = log.child({ route: "/api/progress", method: "POST" }).child({ userId: "u1" });
    child.info("Saved", { method: "PUT" });
    expect(JSON.parse(lines[0].line)).toMatchObject({
      route: "/api/progress",
      method: "PUT",
      userId: "u1",
    });
  });

  test("never throws, even when the writer or a getter does", () => {
    const throwing = createLogger({
      write: () => {
        throw new Error("disk full");
      },
    });
    expect(() => throwing.error("x")).not.toThrow();

    const { log, lines } = capture();
    const hostile = {
      get boom() {
        throw new Error("getter");
      },
    };
    expect(() => log.info("hostile", { hostile })).not.toThrow();
    expect(JSON.parse(lines[0].line).logError).toBe("getter");
  });
});

describe("formatPretty", () => {
  test("a readable line with the stack after it", () => {
    const error = new Error("boom");
    const text = formatPretty("error", "Request failed", { route: "/api/x", error }, time);
    const [first, ...rest] = text.split("\n");
    expect(first).toBe('08:00:00.000 ERROR Request failed route=/api/x error="Error: boom"');
    expect(rest.join("\n")).toContain("boom");
  });
});

describe("loggerOptionsFromEnv", () => {
  test("production: JSON at info", () => {
    expect(loggerOptionsFromEnv({ NODE_ENV: "production" })).toEqual({
      level: "info",
      format: "json",
    });
  });

  test("development: pretty at debug; tests at warn", () => {
    expect(loggerOptionsFromEnv({ NODE_ENV: "development" })).toEqual({
      level: "debug",
      format: "pretty",
    });
    expect(loggerOptionsFromEnv({ NODE_ENV: "test" }).level).toBe("warn");
  });

  test("LOG_LEVEL and LOG_FORMAT override; bad values are ignored", () => {
    expect(
      loggerOptionsFromEnv({ NODE_ENV: "production", LOG_LEVEL: "DEBUG", LOG_FORMAT: "pretty" }),
    ).toEqual({ level: "debug", format: "pretty" });
    expect(loggerOptionsFromEnv({ NODE_ENV: "production", LOG_LEVEL: "loud" }).level).toBe("info");
  });
});
