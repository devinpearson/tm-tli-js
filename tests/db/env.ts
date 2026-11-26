/**
 * Points the app at the test database. Imported first by tests/db/setup.ts, before anything that
 * loads @/lib/prisma (which reads DATABASE_URL when it's first imported). Bun loads .env, so
 * DATABASE_URL may hold the development database here; it is always replaced.
 */
import { testDatabaseUrl } from "./database-url";

process.env.DATABASE_URL = testDatabaseUrl();
process.env.AUTH_SECRET = "db-test-secret-not-for-production";
process.env.AUTH_URL = "http://localhost:3000";
process.env.ADMIN_EMAILS = "listed-admin@example.test";
process.env.TLI_TIME_ZONE = "UTC";
process.env.TM_API_URL = "http://127.0.0.1:9/never-called";
delete process.env.EMAIL_SERVER;
