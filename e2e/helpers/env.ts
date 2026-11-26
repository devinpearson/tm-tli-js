/**
 * Settings shared by playwright.config.ts (which passes them to the e2e server) and the tests.
 * Each can be overridden through the environment of `bun run test:e2e`.
 */
import path from "node:path";

export const E2E_PORT = process.env.E2E_PORT ?? "3100";
// localhost, not 127.0.0.1: Auth.js builds the magic links on localhost, and the session cookie
// has to be on the same host as the pages.
export const BASE_URL = `http://localhost:${E2E_PORT}`;
export const TM_API_PORT = process.env.E2E_TM_API_PORT ?? "3199";

/** Its own database: e2e/reset-db.ts drops and recreates it at every server start. */
export const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? "postgresql://tli:tli@127.0.0.1:5434/tli_e2e";

/** Where the server writes each email as JSON (EMAIL_OUTBOX_DIR in src/lib/email.ts). */
export const OUTBOX_DIR = path.resolve(__dirname, "..", ".run", "outbox");
export const UPLOADS_DIR = path.resolve(__dirname, "..", ".run", "uploads");

/** In ADMIN_EMAILS on the e2e server: signs in as an admin. */
export const ADMIN_EMAIL = "admin@example.test";
