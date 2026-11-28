import { afterEach, describe, expect, test } from "bun:test";

import { loadHomeDistricts, parseDistrictList, resetHomeDistrictsCache } from "./home-districts";

const saved = process.env.TLI_DISTRICTS;
afterEach(() => {
  if (saved === undefined) delete process.env.TLI_DISTRICTS;
  else process.env.TLI_DISTRICTS = saved;
  resetHomeDistrictsCache();
});

describe("home districts (9.1)", () => {
  test("parses a list of district numbers", () => {
    expect(parseDistrictList("74")).toEqual(["74"]);
    expect(parseDistrictList(" 074, 91 ,x, 74 ")).toEqual(["74", "91"]);
    expect(parseDistrictList("")).toEqual([]);
    expect(parseDistrictList(undefined)).toEqual([]);
  });

  test("TLI_DISTRICTS wins without asking the database", async () => {
    process.env.TLI_DISTRICTS = "74";
    expect(await loadHomeDistricts()).toEqual(["74"]);
  });
});
