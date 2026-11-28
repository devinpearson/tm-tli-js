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

/** The same for a district, division or area club list. */
export const CLUB_LIST_TIMEOUT_MS = 8000;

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
/**
 * "C02": an area's code with its division letter first, as the rest of the app writes it
 * (backlogs 9.1, 9.5). Null without an area. Client-safe.
 */
export function areaCode(place: { division: string | null; area: string | null }): string | null {
  const area = place.area?.trim().toUpperCase();
  if (!area) return null;
  const padded = /^\d+$/.test(area) ? area.replace(/^0+(?=\d)/, "").padStart(2, "0") : area;
  const division = place.division?.trim().toUpperCase() ?? "";
  return padded.startsWith(division) ? padded : `${division}${padded}`;
}

/** "Area C02". Null without an area. */
export function areaName(place: { division: string | null; area: string | null }): string | null {
  const code = areaCode(place);
  return code ? `Area ${code}` : null;
}

/**
 * Search results with the clubs in the districts TLI serves first (backlog 9.1): searching
 * "Breakfast" listed District 60's and 76's breakfast clubs before District 74's. `home` is the
 * search limited to those districts; `all` the worldwide one. No duplicates, at most `limit`.
 */
export function homeClubsFirst(home: Club[], all: Club[], limit = CLUB_SEARCH_LIMIT): Club[] {
  const seen = new Set<string>();
  const merged: Club[] = [];
  for (const club of [...home, ...all]) {
    if (seen.has(club.clubNumber)) continue;
    seen.add(club.clubNumber);
    merged.push(club);
  }
  return merged.slice(0, limit);
}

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

// --- Club lists (district, division, area) ---------------------------------------------------

/** Where to list clubs: a district, one of its divisions, or one area of a division. */
export type ClubListScope = { district: string; division?: string | null; area?: string | null };

/** A club from a district, division or area listing, with Toastmasters' own training counts. */
export type ListedClub = Club & {
  /**
   * Officers trained as Toastmasters records it (club performance report), for each of the two
   * training periods of `fiscalYear`. Null when the listing didn't say.
   */
  officersTrained: { round1: number | null; round2: number | null };
  /** The Toastmasters year the counts are for, e.g. "2026-2027"; null when not given. */
  fiscalYear: string | null;
  /**
   * The date Toastmasters' figures are from ("2026-11-25", the listing's `insights.as_of`): the
   * report date, not when it was fetched. Null or absent when the listing didn't say.
   */
  asOf?: string | null;
};

/**
 * A report date ("2026-11-25") from the reports API, or null when it isn't one. A timestamp
 * ("2026-11-25T00:00:00.000Z") gives its date; anything else (empty, a number, an impossible date
 * like "2026-02-30") gives null, so a bad value never breaks a listing.
 */
export function parseAsOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value.trim());
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    return null;
  }
  return `${year}-${month}-${day}`;
}

const looseCount = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((value) => {
    if (value === null || value === undefined || value === "") return null;
    const count = Number(value);
    return Number.isFinite(count) && count >= 0 ? Math.trunc(count) : null;
  });

const listedClubSchema = z.object({
  club_number: z.union([z.string(), z.number()]).transform(String),
  club_name: z.string(),
  club_status: looseText,
  off_trained_round_1: looseCount,
  off_trained_round_2: looseCount,
});

const listAreaSchema = z.object({ area: looseText, clubs: z.array(z.unknown()).nullish() });
const listDivisionSchema = z.object({
  division: looseText,
  areas: z.array(z.unknown()).nullish(),
});

const listResponseSchema = z.object({
  success: z.literal(true),
  fiscal_year: looseText,
  data: z
    .object({
      fiscal_year: looseText,
      divisions: z.array(z.unknown()).nullish(),
      areas: z.array(z.unknown()).nullish(),
      clubs: z.array(z.unknown()).nullish(),
      insights: z.unknown().optional(),
    })
    .nullish(),
});

/** `insights.as_of` from a listing's data, read loosely (insights can be any shape or missing). */
function listingAsOf(insights: unknown): string | null {
  if (!insights || typeof insights !== "object") return null;
  return parseAsOf((insights as { as_of?: unknown }).as_of);
}

/**
 * The clubs in a GET /api/district/{d} (data.divisions[].areas[].clubs[]), /division/{div}
 * (data.areas[].clubs[]) or /area/{div}/{area} (data.clubs[]) response. Division and area come
 * from where a club sits in the listing (the club entries themselves often leave them null).
 * Malformed entries are skipped; a response that isn't a listing at all throws. Every club carries
 * the listing's report date (`data.insights.as_of`) as `asOf`.
 */
export function parseClubListResponse(json: unknown, scope: ClubListScope): ListedClub[] {
  const parsed = listResponseSchema.safeParse(json);
  if (!parsed.success || !parsed.data.data) {
    throw new ClubLookupUnavailableError("Unexpected club list response");
  }
  const data = parsed.data.data;
  const fiscalYear = parsed.data.fiscal_year ?? data.fiscal_year ?? null;
  const asOf = listingAsOf(data.insights);
  const district = scope.district.trim();
  const clubs: ListedClub[] = [];
  const seen = new Set<string>();

  function addClubs(
    entries: unknown[] | null | undefined,
    division: string | null,
    area: string | null,
  ) {
    for (const entry of entries ?? []) {
      const item = listedClubSchema.safeParse(entry);
      if (!item.success) continue;
      const clubNumber = canonicalClubNumber(item.data.club_number);
      const clubName = item.data.club_name.trim();
      if (!clubNumber || !clubName || seen.has(clubNumber)) continue;
      seen.add(clubNumber);
      clubs.push({
        clubNumber,
        clubName,
        district,
        division,
        area,
        status: item.data.club_status,
        officersTrained: {
          round1: item.data.off_trained_round_1,
          round2: item.data.off_trained_round_2,
        },
        fiscalYear,
        asOf,
      });
    }
  }

  function addAreas(entries: unknown[] | null | undefined, division: string | null) {
    for (const entry of entries ?? []) {
      const area = listAreaSchema.safeParse(entry);
      if (area.success) addClubs(area.data.clubs, division, area.data.area);
    }
  }

  if (data.divisions) {
    for (const entry of data.divisions) {
      const division = listDivisionSchema.safeParse(entry);
      if (division.success) addAreas(division.data.areas, division.data.division);
    }
  } else if (data.areas) {
    addAreas(data.areas, scope.division?.trim() || null);
  } else if (data.clubs) {
    addClubs(data.clubs, scope.division?.trim() || null, scope.area?.trim() || null);
  } else {
    throw new ClubLookupUnavailableError("Club list response has no clubs");
  }
  return clubs;
}

/** The reports API path that lists a scope's clubs, or null when the scope isn't usable. */
export function clubListPath(scope: ClubListScope): string | null {
  const segment = (value: string | null | undefined) => {
    const trimmed = value?.trim() ?? "";
    return /^[A-Za-z0-9]{1,10}$/.test(trimmed) ? encodeURIComponent(trimmed) : null;
  };
  const district = segment(scope.district);
  if (!district) return null;
  const hasDivision = Boolean(scope.division?.trim());
  const hasArea = Boolean(scope.area?.trim());
  if (!hasDivision) return hasArea ? null : `/api/district/${district}`;
  const division = segment(scope.division);
  if (!division) return null;
  if (!hasArea) return `/api/district/${district}/division/${division}`;
  const area = segment(scope.area);
  return area ? `/api/district/${district}/area/${division}/${area}` : null;
}

// --- Client ---------------------------------------------------------------------------------

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ClubsClientOptions = {
  baseUrl?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  /** For club lists, which are larger (a district is a few hundred kB). */
  listTimeoutMs?: number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  /** Milliseconds; injectable so cache expiry can be tested without timers. */
  now?: () => number;
};

export type ClubSearchOptions = {
  /** The districts TLI serves: their clubs come first (src/lib/home-districts.ts). */
  homeDistricts?: readonly string[];
};

export type ClubsClient = {
  /**
   * Clubs matching a name, or the one club with that number; the home districts' clubs first.
   * Throws when unavailable.
   */
  searchClubs(query: string, options?: ClubSearchOptions): Promise<Club[]>;
  /** The club with this number, or null when there's none. Throws when unavailable. */
  getClub(clubNumber: string): Promise<Club | null>;
  /**
   * Every club in a district, division or area, or null when the API has no such place (or the
   * scope isn't a valid one). Throws ClubLookupUnavailableError when the API can't be reached.
   */
  listClubs(scope: ClubListScope): Promise<ListedClub[] | null>;
};

export function createClubsClient(options: ClubsClientOptions = {}): ClubsClient {
  const baseUrl = (options.baseUrl ?? DEFAULT_TM_API_URL).replace(/\/+$/, "");
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? CLUB_LOOKUP_TIMEOUT_MS;
  const listTimeoutMs = options.listTimeoutMs ?? CLUB_LIST_TIMEOUT_MS;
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
  async function getJson(path: string, timeout = timeoutMs): Promise<unknown | null> {
    let response: Response;
    try {
      response = await doFetch(`${baseUrl}${path}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(timeout),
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

  /** One upstream search, worldwide or in one district. */
  function searchOnce(q: string, district?: string): Promise<Club[]> {
    return cached(`search:${district ?? "*"}:${q.toLowerCase()}`, async () => {
      const params = new URLSearchParams({ q, limit: String(CLUB_SEARCH_LIMIT) });
      if (district) params.set("district", district);
      const json = await getJson(`/api/club/search?${params}`);
      return json === null ? [] : parseSearchResponse(json);
    });
  }

  async function searchClubs(query: string, options: ClubSearchOptions = {}): Promise<Club[]> {
    const trimmed = query.trim().replace(/\s+/g, " ");
    if (isClubNumberQuery(trimmed)) {
      const club = await getClub(trimmed);
      return club ? [club] : [];
    }
    if (trimmed.length < CLUB_QUERY_MIN_LENGTH) return [];
    const q = trimmed.slice(0, CLUB_QUERY_MAX_LENGTH);
    const districts = [...new Set(options.homeDistricts ?? [])].slice(0, 3);
    if (districts.length === 0) return searchOnce(q);
    const [all, ...home] = await Promise.all([
      searchOnce(q),
      ...districts.map((district) => searchOnce(q, district)),
    ]);
    return homeClubsFirst(home.flat(), all);
  }

  async function listClubs(scope: ClubListScope): Promise<ListedClub[] | null> {
    const path = clubListPath(scope);
    if (!path) return null;
    return cached(`list:${path.toLowerCase()}`, async () => {
      const json = await getJson(path, listTimeoutMs);
      return json === null ? null : parseClubListResponse(json, scope);
    });
  }

  return { searchClubs, getClub, listClubs };
}

let defaultClient: ClubsClient | null = null;

function client(): ClubsClient {
  defaultClient ??= createClubsClient({
    baseUrl: process.env.TM_API_URL?.trim() || DEFAULT_TM_API_URL,
  });
  return defaultClient;
}

/** Searches the configured reports API (TM_API_URL), sharing one cache per process. */
export function searchClubs(query: string, options?: ClubSearchOptions): Promise<Club[]> {
  return client().searchClubs(query, options);
}

/** Looks a club up in the configured reports API (TM_API_URL). */
export function getClub(clubNumber: string): Promise<Club | null> {
  return client().getClub(clubNumber);
}

/** Lists a district's, division's or area's clubs from the configured reports API. */
export function listClubs(scope: ClubListScope): Promise<ListedClub[] | null> {
  return client().listClubs(scope);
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
