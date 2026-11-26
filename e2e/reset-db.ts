/**
 * Drops and recreates the e2e database named by DATABASE_URL (e2e/serve.sh runs it before
 * applying the migrations), so every run starts empty. Refuses any database whose name doesn't
 * contain "e2e": this deletes everything in it.
 */
import { Client } from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const parsed = new URL(url);
const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
if (!/e2e/i.test(name) || !/^[A-Za-z0-9_]+$/.test(name)) {
  console.error(`Refusing to reset "${name}": the e2e database's name must contain "e2e".`);
  process.exit(1);
}

// Connect to the server's maintenance database to drop and create the e2e one.
parsed.pathname = "/postgres";
const client = new Client({ connectionString: parsed.toString() });
await client.connect();
try {
  await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await client.query(`CREATE DATABASE "${name}"`);
  console.log(`[e2e] Recreated database ${name}`);
} finally {
  await client.end();
}
