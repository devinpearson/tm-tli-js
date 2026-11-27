/**
 * Preload for the database-backed tests (`bun run test:db`, see scripts/test-db.ts). It:
 *
 * 1. points DATABASE_URL at TEST_DATABASE_URL, refusing a database not named for tests (./env);
 * 2. replaces the modules that reach outside the process: Auth.js (`auth()` returns the session
 *    the test chose), the clubs lookup, email sending, and next/headers and next/server's after(),
 *    which only work inside a Next.js request;
 * 3. empties every table before each test, so tests don't depend on each other or on order.
 */
import "./env";

import { afterAll, afterEach, beforeEach, mock } from "bun:test";
import * as realNextServer from "next/server";
import * as realClubs from "@/lib/clubs";
import type { EmailMessage } from "@/lib/email";
import * as realEmail from "@/lib/email";

import { prisma, resetTestState, settle, testState } from "./helpers";

mock.module("@/lib/auth", () => ({
  auth: async () => testState.session,
}));

mock.module("@/lib/clubs", () => ({
  ...realClubs,
  getClub: (clubNumber: string) => testState.clubLookup(clubNumber),
  listClubs: (scope: realClubs.ClubListScope) => testState.clubList(scope),
}));

mock.module("@/lib/email", () => ({
  ...realEmail,
  sendEmail: async (message: EmailMessage) => {
    testState.sentEmails.push(message);
    return { delivered: false };
  },
}));

mock.module("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
}));

mock.module("next/server", () => ({
  ...realNextServer,
  after: (task: Promise<unknown> | (() => unknown)) => {
    testState.pendingTasks.push(
      Promise.resolve().then(() => (typeof task === "function" ? task() : task)),
    );
  },
}));

const tables = await prisma.$queryRaw<{ tablename: string }[]>`
  SELECT tablename FROM pg_tables
  WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
`;
if (tables.length === 0) {
  throw new Error("The test database has no tables. Run `bun run test:db`, which migrates it.");
}
const truncate = `TRUNCATE TABLE ${tables.map((table) => `"${table.tablename}"`).join(", ")} CASCADE`;

beforeEach(async () => {
  resetTestState();
  await prisma.$executeRawUnsafe(truncate);
});

afterEach(async () => {
  await settle();
});

afterAll(async () => {
  await prisma.$disconnect();
});
