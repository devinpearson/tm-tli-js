import { describe, expect, test } from "bun:test";

import {
  areaCode,
  areaName,
  type Club,
  ClubLookupUnavailableError,
  canonicalClubNumber,
  clubListPath,
  createClubsClient,
  homeClubsFirst,
  isClubNumberQuery,
  parseAsOf,
  parseClubListResponse,
  parseClubResponse,
  parseSearchResponse,
  resolveClubSelection,
} from "./clubs";

const durban: Club = {
  clubNumber: "2122",
  clubName: "Durban Umgeni Toastmasters Club",
  district: "74",
  division: "D",
  area: "01",
  status: "Active",
};

function clubResponse(info: Record<string, unknown> | null, status: string | null = "Active") {
  return {
    success: true,
    club_number: "00002122",
    data: { club_info: info, status: status === null ? null : { status } },
  };
}

const durbanInfo = {
  club_number: "2122",
  club_name: "Durban Umgeni Toastmasters Club",
  district: "74",
  region: "13",
  division: "D",
  area: "01",
  city: "Durban",
};

function searchResponse(data: unknown[]) {
  return { success: true, data, pagination: { total: data.length } };
}

/** A fake fetch that records the URLs it was asked for and answers from `respond`. */
function fakeFetch(respond: (url: string) => Response | Promise<Response>) {
  const calls: string[] = [];
  const fetch = async (url: string) => {
    calls.push(url);
    return respond(url);
  };
  return { fetch, calls };
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

describe("areaName and homeClubsFirst", () => {
  test("areas read 'Area C02', with the division letter (9.1)", () => {
    expect(areaName({ division: "C", area: "02" })).toBe("Area C02");
    expect(areaName({ division: "c", area: "2" })).toBe("Area C02");
    expect(areaName({ division: "C", area: "C02" })).toBe("Area C02");
    expect(areaName({ division: null, area: "05" })).toBe("Area 05");
    expect(areaName({ division: "C", area: null })).toBeNull();
    expect(areaCode({ division: "c", area: "1" })).toBe("C01");
    expect(areaCode({ division: null, area: null })).toBeNull();
  });

  test("merges without duplicates, up to the limit", () => {
    const club = (clubNumber: string): Club => ({ ...durban, clubNumber });
    expect(
      homeClubsFirst([club("1"), club("2")], [club("3"), club("1"), club("4")], 3).map(
        (item) => item.clubNumber,
      ),
    ).toEqual(["1", "2", "3"]);
  });
});

describe("canonicalClubNumber", () => {
  test("strips leading zeros and spaces", () => {
    expect(canonicalClubNumber("00009682")).toBe("9682");
    expect(canonicalClubNumber(" 9682 ")).toBe("9682");
    expect(canonicalClubNumber("28679883")).toBe("28679883");
  });

  test("rejects anything that isn't a club number", () => {
    expect(canonicalClubNumber("")).toBeNull();
    expect(canonicalClubNumber(null)).toBeNull();
    expect(canonicalClubNumber("0000")).toBeNull();
    expect(canonicalClubNumber("96-82")).toBeNull();
    expect(canonicalClubNumber("club 9682")).toBeNull();
    expect(canonicalClubNumber("1".repeat(13))).toBeNull();
  });
});

describe("isClubNumberQuery", () => {
  test("digits are a number lookup, anything else a name search", () => {
    expect(isClubNumberQuery("00009682")).toBe(true);
    expect(isClubNumberQuery(" 2122 ")).toBe(true);
    expect(isClubNumberQuery("Durban")).toBe(false);
    expect(isClubNumberQuery("200 Watt")).toBe(false);
  });
});

describe("parseSearchResponse", () => {
  test("maps results and canonicalizes numbers", () => {
    const clubs = parseSearchResponse(
      searchResponse([
        {
          club_number: "00002122",
          club_name: "Durban Umgeni Toastmasters Club",
          district: "74",
          division: "D",
          area: "01",
          club_status: "Active",
        },
      ]),
    );
    expect(clubs).toEqual([durban]);
  });

  test("skips malformed entries and duplicates, tolerates missing fields", () => {
    const clubs = parseSearchResponse(
      searchResponse([
        { club_name: "No number" },
        { club_number: "abc", club_name: "Bad number" },
        { club_number: 2122, club_name: "Durban Umgeni Toastmasters Club" },
        { club_number: "2122", club_name: "Duplicate" },
        "junk",
      ]),
    );
    expect(clubs).toEqual([
      { ...durban, district: null, division: null, area: null, status: null },
    ]);
  });

  test("a response that isn't a search result means the API is unavailable", () => {
    expect(() => parseSearchResponse({ success: false })).toThrow(ClubLookupUnavailableError);
    expect(() => parseSearchResponse("<html>")).toThrow(ClubLookupUnavailableError);
  });
});

describe("parseClubResponse", () => {
  test("reads club_info and the status", () => {
    expect(parseClubResponse(clubResponse(durbanInfo))).toEqual(durban);
    expect(parseClubResponse(clubResponse(durbanInfo, "Suspended"))?.status).toBe("Suspended");
    expect(parseClubResponse(clubResponse(durbanInfo, null))?.status).toBeNull();
  });

  test("club_info null means no such club", () => {
    expect(parseClubResponse(clubResponse(null, null))).toBeNull();
  });

  test("an unrecognisable response throws", () => {
    expect(() => parseClubResponse({ error: "boom" })).toThrow(ClubLookupUnavailableError);
  });
});

describe("createClubsClient", () => {
  test("a number query looks the club up directly", async () => {
    const { fetch, calls } = fakeFetch(() => json(clubResponse(durbanInfo)));
    const client = createClubsClient({ fetch, baseUrl: "https://tm.test/" });
    expect(await client.searchClubs("00002122")).toEqual([durban]);
    expect(calls).toEqual(["https://tm.test/api/club/2122"]);
  });

  test("a name query searches by name with a limit", async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(searchResponse([{ club_number: "2122", club_name: "Durban Umgeni" }])),
    );
    const client = createClubsClient({ fetch, baseUrl: "https://tm.test" });
    const clubs = await client.searchClubs("  Durban   Umgeni ");
    expect(clubs.map((c) => c.clubNumber)).toEqual(["2122"]);
    const url = new URL(calls[0] ?? "");
    expect(url.pathname).toBe("/api/club/search");
    expect(url.searchParams.get("q")).toBe("Durban Umgeni");
    expect(url.searchParams.get("limit")).toBe("10");
  });

  test("the districts TLI serves come first (9.1)", async () => {
    const world = [
      { club_number: "8047", club_name: "Bay Street Breakfast", district: "60" },
      { club_number: "4947", club_name: "Breakfast Toastmasters", district: "76" },
      { club_number: "1850907", club_name: "Absa Breakfast", district: "74" },
    ];
    const home = [
      { club_number: "1850907", club_name: "Absa Breakfast", district: "74" },
      { club_number: "2028745", club_name: "The Breakfast Club", district: "74" },
    ];
    const { fetch, calls } = fakeFetch((url) =>
      json(searchResponse(new URL(url).searchParams.get("district") === "74" ? home : world)),
    );
    const client = createClubsClient({ fetch, baseUrl: "https://tm.test" });
    const clubs = await client.searchClubs("Breakfast", { homeDistricts: ["74"] });
    expect(clubs.map((club) => club.clubNumber)).toEqual(["1850907", "2028745", "8047", "4947"]);
    expect(calls.map((call) => new URL(call).searchParams.get("district")).sort()).toEqual([
      "74",
      null,
    ]);
  });

  test("short name queries don't call the API", async () => {
    const { fetch, calls } = fakeFetch(() => json(searchResponse([])));
    const client = createClubsClient({ fetch });
    expect(await client.searchClubs("a")).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  test("an unknown number is null, by 404 or by club_info null", async () => {
    const notFound = createClubsClient({ fetch: fakeFetch(() => json({}, 404)).fetch });
    expect(await notFound.getClub("999")).toBeNull();
    const empty = createClubsClient({
      fetch: fakeFetch(() => json(clubResponse(null, null))).fetch,
    });
    expect(await empty.getClub("999")).toBeNull();
    expect(await empty.searchClubs("999")).toEqual([]);
  });

  test("network errors and server errors are 'unavailable', not 'not found'", async () => {
    const down = createClubsClient({
      fetch: fakeFetch(() => Promise.reject(new TypeError("fetch failed"))).fetch,
    });
    await expect(down.getClub("2122")).rejects.toBeInstanceOf(ClubLookupUnavailableError);
    const broken = createClubsClient({ fetch: fakeFetch(() => json({}, 502)).fetch });
    await expect(broken.searchClubs("Durban")).rejects.toBeInstanceOf(ClubLookupUnavailableError);
    const html = createClubsClient({
      fetch: fakeFetch(() => new Response("<html>", { status: 200 })).fetch,
    });
    await expect(html.getClub("2122")).rejects.toBeInstanceOf(ClubLookupUnavailableError);
  });

  test("a slow API times out as unavailable", async () => {
    const fetch = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const client = createClubsClient({ fetch, timeoutMs: 20 });
    await expect(client.getClub("2122")).rejects.toBeInstanceOf(ClubLookupUnavailableError);
  });

  test("answers are cached until they expire; errors aren't", async () => {
    let time = 0;
    let fail = true;
    const { fetch, calls } = fakeFetch(() =>
      fail ? json({}, 503) : json(clubResponse(durbanInfo)),
    );
    const client = createClubsClient({ fetch, cacheTtlMs: 1000, now: () => time });

    await expect(client.getClub("2122")).rejects.toBeInstanceOf(ClubLookupUnavailableError);
    fail = false;
    expect(await client.getClub("2122")).toEqual(durban);
    expect(await client.getClub("0002122")).toEqual(durban);
    expect(await client.searchClubs("2122")).toEqual([durban]);
    expect(calls).toHaveLength(2);

    time = 1001;
    await client.getClub("2122");
    expect(calls).toHaveLength(3);
  });

  test("name searches share a cache entry regardless of case", async () => {
    const { fetch, calls } = fakeFetch(() => json(searchResponse([])));
    const client = createClubsClient({ fetch });
    await client.searchClubs("Durban");
    await client.searchClubs("durban ");
    expect(calls).toHaveLength(1);
  });

  test("the cache is bounded", async () => {
    const { fetch, calls } = fakeFetch(() => json(searchResponse([])));
    const client = createClubsClient({ fetch, maxCacheEntries: 2 });
    await client.searchClubs("aa");
    await client.searchClubs("bb");
    await client.searchClubs("cc");
    await client.searchClubs("aa");
    expect(calls).toHaveLength(4);
  });
});

describe("resolveClubSelection", () => {
  const found = async () => durban;
  const missing = async () => null;
  const down = async (): Promise<Club | null> => {
    throw new ClubLookupUnavailableError("down");
  };
  const stored = {
    clubNumber: "2122",
    clubName: "Durban Umgeni Toastmasters Club",
    district: "74",
    division: "D",
    area: "01",
  };

  test("no club keeps only the district typed", async () => {
    expect(await resolveClubSelection({ clubNumber: " ", district: " 74 " }, found)).toEqual({
      ok: true,
      verified: false,
      fields: { clubNumber: null, clubName: null, district: "74", division: null, area: null },
    });
  });

  test("a known club fills in its details, ignoring the district typed", async () => {
    expect(await resolveClubSelection({ clubNumber: "00002122", district: "99" }, found)).toEqual({
      ok: true,
      verified: true,
      fields: stored,
    });
  });

  test("an unknown club is refused", async () => {
    const result = await resolveClubSelection({ clubNumber: "0099999" }, missing);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("99999");
  });

  test("a club number that isn't digits is refused without a lookup", async () => {
    let looked = false;
    const result = await resolveClubSelection({ clubNumber: "Durban" }, async () => {
      looked = true;
      return null;
    });
    expect(result.ok).toBe(false);
    expect(looked).toBe(false);
  });

  test("during an outage the number is accepted as typed", async () => {
    expect(await resolveClubSelection({ clubNumber: "0002122", district: "74" }, down)).toEqual({
      ok: true,
      verified: false,
      fields: { clubNumber: "2122", clubName: null, district: "74", division: null, area: null },
    });
  });

  test("an unchanged club is kept during an outage or if it's no longer listed", async () => {
    expect(await resolveClubSelection({ clubNumber: "02122" }, down, stored)).toEqual({
      ok: true,
      verified: false,
      fields: stored,
    });
    expect(await resolveClubSelection({ clubNumber: "2122" }, missing, stored)).toEqual({
      ok: true,
      verified: false,
      fields: stored,
    });
  });

  test("an unchanged club saved during an outage is filled in once it can be checked", async () => {
    const unchecked = { ...stored, clubName: null, division: null, area: null };
    expect(await resolveClubSelection({ clubNumber: "2122" }, found, unchecked)).toEqual({
      ok: true,
      verified: true,
      fields: stored,
    });
  });

  test("other lookup errors aren't swallowed", async () => {
    await expect(
      resolveClubSelection({ clubNumber: "2122" }, async () => {
        throw new Error("bug");
      }),
    ).rejects.toThrow("bug");
  });
});

// Shapes as the reports API answers (trimmed): district → divisions[].areas[].clubs[],
// division → areas[].clubs[], area → clubs[].
const listedClub = (number: string, name: string, round1: number | null = 4) => ({
  club_number: number,
  club_name: name,
  club_status: "Active",
  division: null,
  area: null,
  off_trained_round_1: round1,
  off_trained_round_2: 0,
});

const districtListing = {
  success: true,
  fiscal_year: "2026-2027",
  data: {
    district: "74",
    divisions: [
      {
        division: "A",
        areas: [
          { area: "01", clubs: [listedClub("00000113", "Johannesburg"), { bad: true }] },
          { area: "02", clubs: [listedClub("2122", "Durban Umgeni", null)] },
        ],
      },
      { division: "0D", areas: [{ area: "0A", clubs: [] }] },
    ],
    insights: { as_of: "2026-11-25", month: "November" },
  },
};

describe("club lists", () => {
  test("clubListPath picks the district, division or area endpoint", () => {
    expect(clubListPath({ district: "74" })).toBe("/api/district/74");
    expect(clubListPath({ district: "74", division: "D" })).toBe("/api/district/74/division/D");
    expect(clubListPath({ district: "74", division: "D", area: "01" })).toBe(
      "/api/district/74/area/D/01",
    );
    expect(clubListPath({ district: "74", area: "01" })).toBeNull();
    expect(clubListPath({ district: "../x" })).toBeNull();
    expect(clubListPath({ district: "" })).toBeNull();
  });

  test("parses a district listing with division and area from where clubs sit", () => {
    const clubs = parseClubListResponse(districtListing, { district: "74" });
    expect(clubs).toEqual([
      {
        clubNumber: "113",
        clubName: "Johannesburg",
        district: "74",
        division: "A",
        area: "01",
        status: "Active",
        officersTrained: { round1: 4, round2: 0 },
        fiscalYear: "2026-2027",
        asOf: "2026-11-25",
      },
      expect.objectContaining({
        clubNumber: "2122",
        area: "02",
        officersTrained: { round1: null, round2: 0 },
      }),
    ]);
  });

  test("parses division and area listings", () => {
    const division = parseClubListResponse(
      { success: true, data: { areas: [{ area: "01", clubs: [listedClub("9", "Nine")] }] } },
      { district: "74", division: "D" },
    );
    expect(division[0]).toMatchObject({
      division: "D",
      area: "01",
      fiscalYear: null,
      asOf: null,
    });
    const area = parseClubListResponse(
      { success: true, data: { fiscal_year: "2026-2027", clubs: [listedClub("9", "Nine")] } },
      { district: "74", division: "D", area: "01" },
    );
    expect(area[0]).toMatchObject({ division: "D", area: "01", fiscalYear: "2026-2027" });
  });

  test("reads the report date from insights.as_of, defensively", () => {
    const listing = (insights: unknown) =>
      parseClubListResponse(
        { success: true, data: { clubs: [listedClub("9", "Nine")], insights } },
        { district: "74", division: "D", area: "01" },
      )[0].asOf;
    expect(listing({ as_of: "2026-11-27" })).toBe("2026-11-27");
    expect(listing({ as_of: "2026-11-27T00:00:00.000Z" })).toBe("2026-11-27");
    expect(listing({ as_of: "27 Nov" })).toBeNull();
    expect(listing({ as_of: 20261127 })).toBeNull();
    expect(listing("2026-11-27")).toBeNull();
    expect(listing(null)).toBeNull();
    expect(listing(undefined)).toBeNull();
  });

  test("parseAsOf keeps real calendar dates only", () => {
    expect(parseAsOf(" 2026-11-25 ")).toBe("2026-11-25");
    expect(parseAsOf("2026-02-30")).toBeNull();
    expect(parseAsOf("2026-13-01")).toBeNull();
    expect(parseAsOf("2026-11-25junk")).toBeNull();
    expect(parseAsOf("")).toBeNull();
    expect(parseAsOf(null)).toBeNull();
  });

  test("throws on a response that isn't a listing", () => {
    expect(() => parseClubListResponse({ success: false }, { district: "74" })).toThrow(
      ClubLookupUnavailableError,
    );
    expect(() => parseClubListResponse({ success: true, data: {} }, { district: "74" })).toThrow(
      ClubLookupUnavailableError,
    );
  });

  test("listClubs fetches once, caches, says null for an unknown district and throws when down", async () => {
    const { fetch, calls } = fakeFetch((url) =>
      url.endsWith("/api/district/74") ? json(districtListing) : json({}, 404),
    );
    const client = createClubsClient({ fetch, baseUrl: "https://tm.test" });
    expect(await client.listClubs({ district: "74" })).toHaveLength(2);
    expect(await client.listClubs({ district: "74" })).toHaveLength(2);
    expect(calls).toEqual(["https://tm.test/api/district/74"]);
    expect(await client.listClubs({ district: "999" })).toBeNull();
    expect(await client.listClubs({ district: "" })).toBeNull();

    const down = createClubsClient({
      fetch: fakeFetch(() => {
        throw new TypeError("fetch failed");
      }).fetch,
    });
    await expect(down.listClubs({ district: "74" })).rejects.toBeInstanceOf(
      ClubLookupUnavailableError,
    );
  });
});
