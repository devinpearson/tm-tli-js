import { z } from "zod";

// Zod compiles faster validators with `Function(...)` when it can, and probes for that once.
// The site's Content-Security-Policy has no 'unsafe-eval', so in the browser the probe is a CSP
// violation (Chrome reports it in DevTools Issues and Lighthouse marks best practices down).
// Imported once from Providers, before any client code parses with Zod.
z.config({ jitless: true });
