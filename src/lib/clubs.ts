/**
 * Toastmasters clubs, looked up through the Toastmasters reports API (sibling repo tm-scrapper,
 * https://tm-api.devinpearson.me). Used by the club picker (GET /api/clubs), registration and the
 * profile so that a stored club is a real one, with its canonical number, district, division and
 * area.
 *
 * Club numbers are canonical without leading zeros: "00009682" and "9682" are the same club.
 *
 * Lookups say three different things: a club, "no such club" (null), or "can't tell right now"
 * (ClubLookupUnavailableError). Callers decide what an outage means; registration accepts the
 * number as typed rather than blocking people while the reports API is down.
 *
 * No database access here, so the tests run without DATABASE_URL.
 */

import { z } from "zod";

export const DEFAULT_TM_API_URL = "https://tm-api.devinpearson.me";

/** How long one upstream request may take before the API counts as unavailable. */
export const CLUB_LOOKUP_TIMEOUT_MS = 4000;

/** How long answers (clubs and "no such club", not errors) are remembered. */
export const CLUB_CACHE_TTL_MS = 5 * 60 * 1000;

/** Upper bound on cached answers, so a stream of distinct searches can't grow memory. */
export const CLUB_CACHE_MAX_ENTRIES = 500;

/** Results returned for a name search. */
export const CLUB_SEARCH_LIMIT = 10;

export const CLUB_QUERY_MIN_LENGTH = 2;
export const CLUB_QUERY_MAX_LENGTH = 60;

/** Longest club number accepted; real ones are at most 8 digits. */
const CLUB_NUMBER_MAX_DIGITS = 12;

export type Club = {
  clubNumber: string;
  clubName: string;
  district: string | null;
  division: string | null;
  area: string | null;
  /** "Active", "Suspended", "Ineligible", ... as Toastmasters reports it; null when unknown. */
  status: string | null;
};

/** The reports API couldn't be reached, timed out, or answered with something unusable. */
export class ClubLookupUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ClubLookupUnavailableError";
  }
}

/**
 * The canonical form of a club number: digits only, no leading zeros. Surrounding spaces are
 * ignored. Returns null for anything that isn't a club number (letters, empty, all zeros).
 */
export function canonicalClubNumber(input: string | null | undefined): string | null {
  const trimmed = input?.trim() ?? "";
  if (!/^\d{1,20}$/.test(trimmed)) return null;
  const canonical = trimmed.replace(/^0+/, "");
  if (!canonical || canonical.length > CLUB_NUMBER_MAX_DIGITS) return null;
  return canonical;
}

/** A search for a club number is looked up directly; anything else is a name search. */
export function isClubNumberQuery(query: string): boolean {
  return /^\d+$/.test(query.trim());
}

// --- Response parsing -----------------------------------------------------------------------

/** Optional text that may come back as a string, number, null or be missing. */
const looseText = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text || null;
  });

const clubFields = {
  club_number: z.union([z.string(), z.number()]).transform(String),
  club_name: z.string(),
  district: looseText,
  division: looseText,
  area: looseText,
};

const searchItemSchema = z.object({ ...clubFields, club_status: looseText });

const searchResponseSchema = z.object({
  success: z.literal(true),
  data: z.array(z.unknown()),
});

const clubResponseSchema = z.object({
  success: z.literal(true),
  data: z
    .object({
      club_info: z.object(clubFields).nullish(),
      status: z.object({ status: looseText }).nullish(),
    })
    .nullish(),
});

function toClub(item: z.infer<z.ZodObject<typeof clubFields>>, status: string | null): Club | null {
  const clubNumber = canonicalClubNumber(item.club_number);
  const clubName = item.club_name.trim();
  if (!clubNumber || !clubName) return null;
  return {
    clubNumber,
    clubName,
    district: item.district,
    division: item.division,
    area: item.area,
    status,
  };
}

/**
 * Clubs from a GET /api/club/search response. Malformed entries are skipped rather than failing
 * the whole search; a response that isn't a search result at all throws, because that means the
 * API isn't answering properly.
 */
export function parseSearchResponse(json: unknown): Club[] {
  const parsed = searchResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new ClubLookupUnavailableError("Unexpected club search response");
  }
  const clubs: Club[] = [];
  const seen = new Set<string>();
  for (const entry of parsed.data.data) {
    const item = searchItemSchema.safeParse(entry);
    if (!item.success) continue;
    const club = toClub(item.data, item.data.club_status);
    if (club && !seen.has(club.clubNumber)) {
      seen.add(club.clubNumber);
      clubs.push(club);
    }
  }
  return clubs;
}

/**
 * The club from a GET /api/club/{number} response, or null when the API has no such club (it
 * answers unknown numbers with `club_info: null`). Throws when the response isn't recognisable.
 */
export function parseClubResponse(json: unknown): Club | null {
  const parsed = clubResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new ClubLookupUnavailableError("Unexpected club response");
  }
  const info = parsed.data.data?.club_info;
  if (!info) return null;
  return toClub(info, parsed.data.data?.status?.status ?? null);
}

// --- Client ---------------------------------------------------------------------------------

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ClubsClientOptions = {
  baseUrl?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  /** Milliseconds; injectable so cache expiry can be tested without timers. */
  now?: () => number;
};

export type ClubsClient = {
  /** Clubs matching a name, or the one club with that number. Throws when unavailable. */
  searchClubs(query: string): Promise<Club[]>;
  /** The club with this number, or null when there's none. Throws when unavailable. */
  getClub(clubNumber: string): Promise<Club | null>;
};

export function createClubsClient(options: ClubsClientOptions = {}): ClubsClient {
  const baseUrl = (options.baseUrl ?? DEFAULT_TM_API_URL).replace(/\/+$/, "");
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? CLUB_LOOKUP_TIMEOUT_MS;
  const ttl = options.cacheTtlMs ?? CLUB_CACHE_TTL_MS;
  const maxEntries = options.maxCacheEntries ?? CLUB_CACHE_MAX_ENTRIES;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { expiresAt: number; value: unknown }>();

  async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now()) return hit.value as T;
    if (hit) cache.delete(key);
    // Errors aren't cached: the next keystroke after an outage should try again.
    const value = await load();
    if (cache.size >= maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, { expiresAt: now() + ttl, value });
    return value;
  }

  /** The parsed JSON body, null for a 404, or ClubLookupUnavailableError. */
  async function getJson(path: string): Promise<unknown | null> {
    let response: Response;
    try {
      response = await doFetch(`${baseUrl}${path}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new ClubLookupUnavailableError("Club lookup failed", { cause: error });
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new ClubLookupUnavailableError(`Club lookup answered ${response.status}`);
    }
    try {
      return await response.json();
    } catch (error) {
      throw new ClubLookupUnavailableError("Club lookup sent invalid JSON", { cause: error });
    }
  }

  async function getClub(clubNumber: string): Promise<Club | null> {
    const canonical = canonicalClubNumber(clubNumber);
    if (!canonical) return null;
    return cached(`club:${canonical}`, async () => {
      const json = await getJson(`/api/club/${encodeURIComponent(canonical)}`);
      return json === null ? null : parseClubResponse(json);
    });
  }

  async function searchClubs(query: string): Promise<Club[]> {
    const trimmed = query.trim().replace(/\s+/g, " ");
    if (isClubNumberQuery(trimmed)) {
      const club = await getClub(trimmed);
      return club ? [club] : [];
    }
    if (trimmed.length < CLUB_QUERY_MIN_LENGTH) return [];
    const q = trimmed.slice(0, CLUB_QUERY_MAX_LENGTH);
    return cached(`search:${q.toLowerCase()}`, async () => {
      const params = new URLSearchParams({ q, limit: String(CLUB_SEARCH_LIMIT) });
      const json = await getJson(`/api/club/search?${params}`);
      return json === null ? [] : parseSearchResponse(json);
    });
  }

  return { searchClubs, getClub };
}

let defaultClient: ClubsClient | null = null;

function client(): ClubsClient {
  defaultClient ??= createClubsClient({
    baseUrl: process.env.TM_API_URL?.trim() || DEFAULT_TM_API_URL,
  });
  return defaultClient;
}

/** Searches the configured reports API (TM_API_URL), sharing one cache per process. */
export function searchClubs(query: string): Promise<Club[]> {
  return client().searchClubs(query);
}

/** Looks a club up in the configured reports API (TM_API_URL). */
export function getClub(clubNumber: string): Promise<Club | null> {
  return client().getClub(clubNumber);
}

// --- Saving a chosen club -------------------------------------------------------------------

/** The club fields stored on User and PendingRegistration. */
export type ClubFields = {
  clubNumber: string | null;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
};

export const NO_CLUB: ClubFields = {
  clubNumber: null,
  clubName: null,
  district: null,
  division: null,
  area: null,
};

export type ClubResolution =
  | { ok: true; fields: ClubFields; verified: boolean }
  | { ok: false; error: string };

function cleanDistrict(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

/**
 * What to store for the club someone chose.
 *
 * - No club: everything null except the district they typed, if any (a district officer may not
 *   belong to a club).
 * - A club the reports API knows: its canonical number, name, district, division and area.
 * - A club it doesn't know: an error, so a typo can't be saved.
 * - The API is unavailable: the number as typed (canonicalized), the district as typed, and no
 *   name, division or area, so an outage doesn't block anyone.
 *
 * `current` is what's already stored (the profile). When the club hasn't changed it is kept as it
 * is, except that a club saved during an outage is filled in once the API knows it; saving
 * another field never fails because of an old club.
 */
export async function resolveClubSelection(
  input: { clubNumber?: string | null; district?: string | null },
  lookup: (clubNumber: string) => Promise<Club | null>,
  current: ClubFields | null = null,
): Promise<ClubResolution> {
  const typed = input.clubNumber?.trim() ?? "";
  if (!typed) {
    return {
      ok: true,
      fields: { ...NO_CLUB, district: cleanDistrict(input.district) },
      verified: false,
    };
  }

  const clubNumber = canonicalClubNumber(typed);
  if (!clubNumber) {
    return { ok: false, error: "A club number is digits only, for example 9682." };
  }

  const unchanged =
    current?.clubNumber != null && canonicalClubNumber(current.clubNumber) === clubNumber;

  try {
    const club = await lookup(clubNumber);
    if (club) {
      return {
        ok: true,
        fields: {
          clubNumber: club.clubNumber,
          clubName: club.clubName,
          district: club.district,
          division: club.division,
          area: club.area,
        },
        verified: true,
      };
    }
    if (unchanged && current) return { ok: true, fields: current, verified: false };
    return {
      ok: false,
      error: `There's no Toastmasters club number ${clubNumber}. Check the number, search by club name, or leave the club empty.`,
    };
  } catch (error) {
    if (!(error instanceof ClubLookupUnavailableError)) throw error;
    if (unchanged && current) return { ok: true, fields: current, verified: false };
    return {
      ok: true,
      fields: { ...NO_CLUB, clubNumber, district: cleanDistrict(input.district) },
      verified: false,
    };
  }
}
