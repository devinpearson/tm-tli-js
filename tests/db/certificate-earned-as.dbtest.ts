import { describe, expect, test } from "bun:test";

import { buildCertificateContent, getOwnCertificate } from "@/lib/certificates";
import { resetHomeDistrictsCache } from "@/lib/home-districts";

import { createCompletion, createCourse, createUser, prisma } from "./helpers";

describe("certificates name the club and role (9.2)", () => {
  test("from the completion's snapshot, not today's profile", async () => {
    const sipho = await createUser({
      name: "Sipho Ndlovu",
      officerRole: "Club Treasurer",
      clubNumber: "2028745",
      clubName: "The Breakfast Club Toastmasters",
    });
    const course = await createCourse({ title: "Club Officer Training" });
    const { completion } = await createCompletion(sipho, course, new Date("2026-11-28T10:00:00Z"));
    await prisma.courseCompletion.update({
      where: { id: completion.id },
      data: { clubName: "The Breakfast Club Toastmasters" },
    });
    await prisma.user.update({
      where: { id: sipho.id },
      data: { officerRole: "Club President", clubName: "Another Club" },
    });

    const own = await getOwnCertificate(completion.certificateCode, sipho.id);
    if (!own) throw new Error("expected the certificate");
    expect(buildCertificateContent(own.completion, null, "https://tli.test").earnedAs).toBe(
      "as Club Treasurer of The Breakfast Club Toastmasters",
    );
  });
});

describe("club search order (9.1)", () => {
  test("without TLI_DISTRICTS, the districts in leader access come first", async () => {
    // The search order itself is unit-tested (src/lib/clubs.test.ts); this is the fallback.
    const { loadHomeDistricts } = await import("@/lib/home-districts");
    resetHomeDistrictsCache();
    const saved = process.env.TLI_DISTRICTS;
    delete process.env.TLI_DISTRICTS;
    try {
      const leader = await createUser();
      await prisma.leaderScope.create({
        data: { userId: leader.id, level: "AREA", district: "074", division: "C", area: "02" },
      });
      expect(await loadHomeDistricts()).toEqual(["74"]);
    } finally {
      if (saved !== undefined) process.env.TLI_DISTRICTS = saved;
      resetHomeDistrictsCache();
    }
  });
});
