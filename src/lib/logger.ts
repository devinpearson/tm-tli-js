/**
 * The app's logger. In production each entry is one line of JSON on stdout/stderr, which Docker
 * keeps and promtail ships to Loki (deploy/README.md, "Logs"):
 *
 *   {"time":"2026-11-26T08:00:00.000Z","level":"error","msg":"Request failed","route":"/api/progress","error":{"name":"Error","message":"…","stack":"…"}}
 *
 * In development it prints readable lines instead. LOG_LEVEL (debug, info, warn, error) sets the
 * lowest level written: info by default in production, warn in tests, debug otherwise.
 * LOG_FORMAT (json or pretty) overrides the format.
 *
 * Fields are redacted by key (passwords, tokens, secrets, cookies, authorization, email
 * addresses) and every string is scrubbed of URL query values that can carry a credential
 * (`token=`, `email=`, …), bearer tokens and email addresses, so a magic-link URL never reaches
 * the log. Logging never throws.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** A logger that adds `fields` to every entry. */
  child(fields: LogFields): Logger;
}

export type LogFormat = "json" | "pretty";

export type LoggerOptions = {
  level?: LogLevel;
  format?: LogFormat;
  /** Where lines go; by default info and debug to stdout, warn and error to stderr. */
  write?: (line: string, level: LogLevel) => void;
  now?: () => Date;
  fields?: LogFields;
};

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export const REDACTED = "[redacted]";

/** Keys whose values are never logged. */
const SENSITIVE_KEY =
  /pass(word|wd)?$|passphrase|token|secret|authorization|cookie|e-?mail|api[-_]?key|credential|signature|^otp$/i;

/** Query parameters whose values are removed from any logged string. */
const SENSITIVE_QUERY =
  /([?&;](?:token|access_token|refresh_token|id_token|email|code|key|secret|signature|sig|password|callbackUrl|redirect|state)=)[^&#\s"'<>]*/gi;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g;
const EMAIL_ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** user:password@ in URLs such as SMTP or database connection strings. */
const URL_CREDENTIALS = /(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi;

const MAX_DEPTH = 6;
const MAX_STRING = 8000;

export function parseLevel(value: string | undefined): LogLevel | undefined {
  const level = value?.trim().toLowerCase();
  return level && level in LEVELS ? (level as LogLevel) : undefined;
}

/** Removes credentials and email addresses from free text. */
export function scrubString(value: string): string {
  let text = value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  text = text.replace(URL_CREDENTIALS, `$1${REDACTED}@`);
  text = text.replace(SENSITIVE_QUERY, `$1${REDACTED}`);
  text = text.replace(BEARER, `$1 ${REDACTED}`);
  text = text.replace(EMAIL_ADDRESS, REDACTED);
  return text;
}

/** An Error as plain fields: name, message, stack, and digest/code/cause when present. */
export function serializeError(error: unknown, depth = 0): Record<string, unknown> {
  if (!(error instanceof Error)) {
    return { name: "NonError", message: scrubString(safeString(error)) };
  }
  const out: Record<string, unknown> = {
    name: error.name,
    message: scrubString(error.message),
  };
  if (error.stack) out.stack = scrubString(error.stack);
  const extra = error as Error & { digest?: unknown; code?: unknown; cause?: unknown };
  if (extra.digest !== undefined) out.digest = safeString(extra.digest);
  if (typeof extra.code === "string" || typeof extra.code === "number") out.code = extra.code;
  if (extra.cause !== undefined && depth < 3) out.cause = serializeError(extra.cause, depth + 1);
  return out;
}

function safeString(value: unknown): string {
  try {
    return String(value);
  } catch {
    return "[unprintable]";
  }
}

/** A copy of `value` that is safe to log: redacted, error objects expanded, no cycles. */
export function sanitize(
  value: unknown,
  key = "",
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (key && SENSITIVE_KEY.test(key)) {
    return value === undefined || value === null ? value : REDACTED;
  }
  if (typeof value === "string") return scrubString(value);
  if (value === null || typeof value !== "object") {
    if (typeof value === "bigint") return value.toString();
    if (typeof value === "function" || typeof value === "symbol") return undefined;
    return value;
  }
  if (value instanceof Error) return serializeError(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof URL) return scrubString(value.href);
  if (seen.has(value)) return "[circular]";
  if (depth >= MAX_DEPTH) return "[truncated]";
  seen.add(value);
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((item) => sanitize(item, "", depth + 1, seen));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const clean = sanitize(v, k, depth + 1, seen);
    if (clean !== undefined) out[k] = clean;
  }
  return out;
}

/** One JSON line: time, level, msg, then the fields. */
export function formatJson(level: LogLevel, msg: string, fields: LogFields, time: Date): string {
  const clean = sanitize(fields) as Record<string, unknown>;
  const { time: _t, level: _l, msg: _m, ...rest } = clean;
  return JSON.stringify({ time: time.toISOString(), level, msg: scrubString(msg), ...rest });
}

/** A readable line for development: `12:00:00.000 INFO  msg key=value`, then any stack. */
export function formatPretty(level: LogLevel, msg: string, fields: LogFields, time: Date): string {
  const clean = sanitize(fields) as Record<string, unknown>;
  const stacks: string[] = [];
  const parts: string[] = [];
  for (const [key, value] of Object.entries(clean)) {
    if (value && typeof value === "object" && "message" in value && "name" in value) {
      const err = value as { name: string; message: string; stack?: string };
      parts.push(`${key}=${JSON.stringify(`${err.name}: ${err.message}`)}`);
      if (err.stack) stacks.push(err.stack);
      continue;
    }
    parts.push(
      `${key}=${typeof value === "string" ? quoteIfNeeded(value) : JSON.stringify(value)}`,
    );
  }
  const clock = time.toISOString().slice(11, 23);
  const head = `${clock} ${level.toUpperCase().padEnd(5)} ${scrubString(msg)}`;
  const line = parts.length > 0 ? `${head} ${parts.join(" ")}` : head;
  return stacks.length > 0 ? `${line}\n${stacks.join("\n")}` : line;
}

function quoteIfNeeded(value: string): string {
  return /^[^\s"=]+$/.test(value) ? value : JSON.stringify(value);
}

function defaultWrite(line: string, level: LogLevel) {
  // Looked up on each call, so tests that replace console methods still take effect.
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/** The level and format the environment asks for. */
export function loggerOptionsFromEnv(env: Record<string, string | undefined>): {
  level: LogLevel;
  format: LogFormat;
} {
  const production = env.NODE_ENV === "production";
  const defaultLevel: LogLevel = production ? "info" : env.NODE_ENV === "test" ? "warn" : "debug";
  const format = env.LOG_FORMAT?.trim().toLowerCase();
  return {
    level: parseLevel(env.LOG_LEVEL) ?? defaultLevel,
    format: format === "json" || format === "pretty" ? format : production ? "json" : "pretty",
  };
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const minimum = LEVELS[options.level ?? "info"];
  const format = options.format === "pretty" ? formatPretty : formatJson;
  const write = options.write ?? defaultWrite;
  const now = options.now ?? (() => new Date());
  const bound = options.fields ?? {};

  function log(level: LogLevel, msg: string, fields?: LogFields) {
    if (LEVELS[level] < minimum) return;
    try {
      write(format(level, msg, { ...bound, ...fields }, now()), level);
    } catch (error) {
      try {
        write(
          JSON.stringify({
            time: new Date().toISOString(),
            level,
            msg: scrubString(safeString(msg)),
            logError: safeString((error as Error)?.message ?? error),
          }),
          level,
        );
      } catch {
        // Nothing left to do: logging must never break a request.
      }
    }
  }

  return {
    debug: (msg, fields) => log("debug", msg, fields),
    info: (msg, fields) => log("info", msg, fields),
    warn: (msg, fields) => log("warn", msg, fields),
    error: (msg, fields) => log("error", msg, fields),
    child: (fields) => createLogger({ ...options, fields: { ...bound, ...fields } }),
  };
}

/** The app's logger, configured from NODE_ENV, LOG_LEVEL and LOG_FORMAT. */
export const logger: Logger = createLogger(loggerOptionsFromEnv(process.env));
