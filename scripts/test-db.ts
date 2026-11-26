/**
 * `bun run test:db`: the route tests that need PostgreSQL (tests/db/*.dbtest.ts).
 *
 * 1. Checks TEST_DATABASE_URL names a test database (the tests delete every row).
 * 2. Applies the migrations to it with `prisma migrate deploy`.
 * 3. Runs `bun test` on the DB test files with tests/db/setup.ts preloaded.
 *
 * Extra arguments go to `bun test`, e.g. `bun run test:db -t "sequence"` or
 * `bun run test:db tests/db/progress.dbtest.ts`. The files use the .dbtest.ts suffix so a plain
 * `bun test` (the unit tests, no database) never picks them up.
 */
import { testDatabaseUrl } from "../tests/db/database-url";

let url: string;
try {
  url = testDatabaseUrl();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const env = { ...process.env, DATABASE_URL: url, TEST_DATABASE_URL: url };

function run(cmd: string[]) {
  const result = Bun.spawnSync(cmd, { env, stdout: "inherit", stderr: "inherit" });
  if (result.exitCode !== 0) process.exit(result.exitCode ?? 1);
}

run([process.execPath, "x", "prisma", "migrate", "deploy"]);

const args = process.argv.slice(2);
const files = args.some((arg) => arg.endsWith(".dbtest.ts"))
  ? []
  : [...new Bun.Glob("tests/db/**/*.dbtest.ts").scanSync(".")].sort().map((file) => `./${file}`);

run([process.execPath, "test", "--preload", "./tests/db/setup.ts", ...files, ...args]);
