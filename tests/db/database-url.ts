/**
 * The database the DB-backed tests may use. They truncate every table, so they refuse any URL
 * whose database name doesn't contain "test": a wrong TEST_DATABASE_URL must never wipe real data.
 * Shared by scripts/test-db.ts (before migrating) and tests/db/setup.ts (before connecting).
 */
export function testDatabaseUrl(value: string | undefined = process.env.TEST_DATABASE_URL): string {
  if (!value) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Example: postgresql://tli:tli@127.0.0.1:5434/tli_test",
    );
  }
  let name: string;
  try {
    name = decodeURIComponent(new URL(value).pathname.replace(/^\//, ""));
  } catch {
    throw new Error("TEST_DATABASE_URL is not a valid URL.");
  }
  if (!name.toLowerCase().includes("test")) {
    throw new Error(
      `Refusing to run: the database "${name || "(none)"}" in TEST_DATABASE_URL doesn't contain "test". These tests delete every row.`,
    );
  }
  return value;
}
