/**
 * The districts TLI serves (backlog 9.1): club search lists their clubs first, so a new officer
 * searching "Breakfast" finds District 74's breakfast clubs before District 60's.
 *
 * TLI_DISTRICTS ("74", or "74, 91" for more than one) when set; otherwise the districts admins
 * have given leader access in, which a running district always has. Server-only.
 */

import { logger } from "@/lib/logger";

/** How long the leader-scope fallback is kept before asking the database again. */
const CACHE_MS = 10 * 60 * 1000;

/** "74, 091 ,x" -> ["74", "91"]: district numbers only, leading zeros dropped. */
export function parseDistrictList(value: string | null | undefined): string[] {
  return [
    ...new Set(
      (value ?? "")
        .split(/[,\s]+/)
        .map((item) => item.trim())
        .filter((item) => /^\d{1,4}$/.test(item))
        .map((item) => item.replace(/^0+(?=\d)/, "")),
    ),
  ];
}

let cache: { at: number; districts: string[] } | null = null;

export async function loadHomeDistricts(now: number = Date.now()): Promise<string[]> {
  const configured = parseDistrictList(process.env.TLI_DISTRICTS);
  if (configured.length) return configured;
  if (cache && now - cache.at < CACHE_MS) return cache.districts;
  try {
    const { prisma } = await import("@/lib/prisma");
    const scopes = await prisma.leaderScope.findMany({
      distinct: ["district"],
      select: { district: true },
    });
    const districts = parseDistrictList(scopes.map((scope) => scope.district).join(","));
    cache = { at: now, districts };
    return districts;
  } catch (error) {
    // Search still works, just worldwide order.
    logger.warn("Couldn't read the districts TLI serves", { error });
    return [];
  }
}

/** For tests: forget the cached fallback. */
export function resetHomeDistrictsCache() {
  cache = null;
}
