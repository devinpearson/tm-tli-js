import type { Instrumentation } from "next";

import { logger } from "@/lib/logger";

/**
 * Unhandled server errors (Server Components, route handlers, server actions, the proxy), one
 * log line each with the route and the digest. The error pages show that digest ("Reference for support:
 * …"), so a user's report can be matched to the line in Loki or `docker compose logs app`
 * (deploy/README.md, "Logs"). The query string is left out of `path`: it can hold tokens.
 */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String((error as { digest: unknown }).digest)
      : undefined;
  logger.error("Unhandled server error", {
    route: context.routePath,
    routeType: context.routeType,
    method: request.method,
    path: request.path.split("?")[0],
    digest,
    error,
  });
};
