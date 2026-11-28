import { describe, expect, test } from "bun:test";

import { loadUserChecks } from "@/lib/user-checks";

import { createUser } from "./helpers";

describe("loadUserChecks", () => {
  test("flags likely duplicates and two people in one office", async () => {
    const zola = await createUser({
      name: "Zola Khumalo",
      clubNumber: "5555",
      clubName: "Durban North",
      officerRole: "Club President",
      memberNumber: "PN-01112223",
    });
    const zolaK = await createUser({
      name: "Zola K",
      clubNumber: "00005555",
      clubName: "Durban North",
      officerRole: "Club President",
      memberNumber: "PN-09998887",
    });
    const oldTreasurer = await createUser({
      name: "Ann Old",
      clubNumber: "5555",
      clubName: "Durban North",
      officerRole: "Club Treasurer",
    });
    const newTreasurer = await createUser({
      name: "Ben New",
      clubNumber: "5555",
      clubName: "Durban North",
      officerRole: "Club Secretary",
      additionalOfficerRoles: ["Club Treasurer"],
    });
    const sameNumber = await createUser({ name: "Lindiwe Ngcobo", memberNumber: "PN-04445556" });
    const sameNumberAgain = await createUser({ name: "L Ngcobo", memberNumber: "4445556" });
    await createUser({ name: "Someone Else", clubNumber: "5555" });

    const { duplicates, sharedOffices, flagged } = await loadUserChecks();
    expect(duplicates.map((pair) => [pair.keep.id, pair.duplicate.id, pair.reasons])).toEqual([
      [sameNumber.id, sameNumberAgain.id, ["member_number"]],
      [zola.id, zolaK.id, ["same_role"]],
    ]);
    expect(
      sharedOffices.map((office) => [office.role, office.holders.map((holder) => holder.id)]),
    ).toEqual([
      ["Club President", [zola.id, zolaK.id]],
      ["Club Treasurer", [oldTreasurer.id, newTreasurer.id]],
    ]);
    expect(flagged.duplicate.has(zola.id)).toBe(true);
    expect(flagged.sharedOffice.has(newTreasurer.id)).toBe(true);
    expect(flagged.duplicate.has(newTreasurer.id)).toBe(false);
  });
});
