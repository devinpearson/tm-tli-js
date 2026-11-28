import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";

import {
  A4_LANDSCAPE,
  buildCertificateContent,
  certificateEarnedAs,
  certificatePdfFilename,
  certificateVerifyUrl,
  findRoundForDate,
  formatCertificateDate,
  renderCertificatePdf,
  resolveAppOrigin,
  toPublicVerification,
  toWinAnsi,
  wrapText,
} from "./certificates";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

const completion = {
  name: "Thandi Ndlovu",
  courseTitle: "Club President Training",
  completedAt: new Date("2026-08-14T21:30:00Z"),
  certificateCode: "TLI-7K3M-Q9TB",
  memberNumber: "PN-1234567",
  clubName: "Sandton Speakers",
};

describe("formatCertificateDate", () => {
  test("the calendar day in the given time zone (UTC without TLI_TIME_ZONE)", () => {
    expect(formatCertificateDate(new Date("2026-11-26T23:59:59Z"), "UTC")).toBe("26 November 2026");
    expect(formatCertificateDate(new Date("2026-01-01T00:00:00Z"), "UTC")).toBe("1 January 2026");
  });

  test("just after midnight in Johannesburg is that day, not the day before in UTC", () => {
    // 00:30 on 27 November in Johannesburg (UTC+2) is still 26 November in UTC.
    const instant = new Date("2026-11-26T22:30:00Z");
    expect(formatCertificateDate(instant, "Africa/Johannesburg")).toBe("27 November 2026");
    expect(formatCertificateDate(instant, "UTC")).toBe("26 November 2026");
  });
});

describe("findRoundForDate", () => {
  const rounds = [
    { name: "Round 1 2026-27", startsOn: day("2026-06-01"), endsOn: day("2026-08-31") },
    { name: "Round 2 2026-27", startsOn: day("2026-11-01"), endsOn: day("2027-02-28") },
  ];

  test("includes the first and last day", () => {
    expect(findRoundForDate(rounds, new Date("2026-06-01T00:00:00Z"))?.name).toBe(
      "Round 1 2026-27",
    );
    expect(findRoundForDate(rounds, new Date("2026-08-31T23:59:59Z"))?.name).toBe(
      "Round 1 2026-27",
    );
  });

  test("the round boundary follows the district's time zone, as club counting does", () => {
    // 00:30 on 1 September in Johannesburg: Round 1 has ended there, though it's 31 August in UTC.
    const instant = new Date("2026-08-31T22:30:00Z");
    expect(findRoundForDate(rounds, instant, "UTC")?.name).toBe("Round 1 2026-27");
    expect(findRoundForDate(rounds, instant, "Africa/Johannesburg")).toBeNull();
    // 00:30 on 1 November there: Round 2 has begun.
    expect(
      findRoundForDate(rounds, new Date("2026-10-31T22:30:00Z"), "Africa/Johannesburg")?.name,
    ).toBe("Round 2 2026-27");
  });

  test("returns null between rounds", () => {
    expect(findRoundForDate(rounds, new Date("2026-09-01T00:00:00Z"))).toBeNull();
    expect(findRoundForDate([], new Date())).toBeNull();
  });

  test("prefers the round that started latest when rounds overlap", () => {
    const overlapping = [
      ...rounds,
      { name: "Catch-up", startsOn: day("2026-08-15"), endsOn: day("2026-09-15") },
    ];
    expect(findRoundForDate(overlapping, day("2026-08-20"))?.name).toBe("Catch-up");
    expect(findRoundForDate(overlapping, day("2026-08-10"))?.name).toBe("Round 1 2026-27");
  });
});

describe("URLs and filenames", () => {
  test("verify URL drops a trailing slash on the origin", () => {
    expect(certificateVerifyUrl("https://tli.example.org/", "TLI-7K3M-Q9TB")).toBe(
      "https://tli.example.org/verify/TLI-7K3M-Q9TB",
    );
  });

  test("PDF filename", () => {
    expect(certificatePdfFilename("TLI-7K3M-Q9TB")).toBe("tli-certificate-TLI-7K3M-Q9TB.pdf");
  });

  test("resolveAppOrigin prefers AUTH_URL, else the request host", () => {
    expect(resolveAppOrigin("https://tli.example.org/some/path", "internal:3000", "http")).toBe(
      "https://tli.example.org",
    );
    expect(resolveAppOrigin(undefined, "localhost:3000", null)).toBe("http://localhost:3000");
    expect(resolveAppOrigin("", "tli.example.org", "https, http")).toBe("https://tli.example.org");
    expect(resolveAppOrigin("not a url", "tli.example.org", "https")).toBe(
      "https://tli.example.org",
    );
  });
});

describe("certificate content", () => {
  test("builds every line, with the round when there is one", () => {
    const content = buildCertificateContent(
      completion,
      { name: "Round 1 2026-27" },
      "https://tli.example.org",
    );
    expect(content).toEqual({
      issuer: "Toastmasters Leadership Institute",
      title: "Certificate of Completion",
      name: "Thandi Ndlovu",
      courseTitle: "Club President Training",
      completedOn: "14 August 2026",
      roundName: "Round 1 2026-27",
      earnedAs: "of Sandton Speakers",
      code: "TLI-7K3M-Q9TB",
      verifyUrl: "https://tli.example.org/verify/TLI-7K3M-Q9TB",
    });
    expect(buildCertificateContent(completion, null, "https://x").roundName).toBeNull();
  });

  test("says the office and club it was earned under (9.2)", () => {
    expect(
      certificateEarnedAs({
        officerRole: "Club Treasurer",
        clubName: "The Breakfast Club Toastmasters",
        clubNumber: "2028745",
      }),
    ).toBe("as Club Treasurer of The Breakfast Club Toastmasters");
    expect(
      certificateEarnedAs({
        officerRole: "Club Secretary",
        additionalOfficerRoles: ["Club Treasurer", "Sergeant at Arms"],
        clubName: null,
        clubNumber: "3888",
      }),
    ).toBe("as Club Secretary, Club Treasurer and Sergeant at Arms of Club #3888");
    expect(certificateEarnedAs({ officerRole: "Area Director" })).toBe("as Area Director");
    expect(certificateEarnedAs({ officerRole: "Other", clubName: "Pinelands Club" })).toBe(
      "of Pinelands Club",
    );
    expect(certificateEarnedAs({})).toBeNull();
    expect(
      buildCertificateContent(
        { ...completion, officerRole: "Club President", clubName: "Pinelands Club" },
        null,
        "https://x",
      ).earnedAs,
    ).toBe("as Club President of Pinelands Club");
  });

  test("public verification exposes only name, course, date and round", () => {
    const view = toPublicVerification(completion, null);
    expect(Object.keys(view).sort()).toEqual(["completedOn", "courseTitle", "name", "roundName"]);
    expect(JSON.stringify(view)).not.toContain("PN-1234567");
    expect(JSON.stringify(view)).not.toContain("Sandton");
  });
});

describe("toWinAnsi", () => {
  test("keeps Latin-1 and typographic punctuation", () => {
    expect(toWinAnsi("Zoë O’Brien – Müller")).toBe("Zoë O’Brien – Müller");
  });

  test("strips accents it can't encode and replaces the rest", () => {
    expect(toWinAnsi("Łucja Kowalczyk-Ćwik")).toBe("Lucja Kowalczyk-Cwik");
    expect(toWinAnsi("Nguyễn Văn An")).toBe("Nguyen Van An");
    expect(toWinAnsi("李 Wei")).toBe("? Wei");
  });

  test("collapses whitespace", () => {
    expect(toWinAnsi("  Ann\n  Lee\t")).toBe("Ann Lee");
  });
});

describe("wrapText", () => {
  const measure = (s: string) => s.length;

  test("wraps by word within the width", () => {
    expect(wrapText("one two three four", 9, measure)).toEqual(["one two", "three", "four"]);
  });

  test("keeps an over-long word on its own line", () => {
    expect(wrapText("a extraordinarily b", 5, measure)).toEqual(["a", "extraordinarily", "b"]);
  });
});

describe("renderCertificatePdf", () => {
  test("produces a one-page A4 landscape PDF", async () => {
    const content = buildCertificateContent(
      {
        ...completion,
        name: "Łucja 李",
        courseTitle: "A ".repeat(80),
        officerRole: "Vice President Public Relations",
        additionalOfficerRoles: ["Club Secretary"],
        clubName: "Ŵ".repeat(90),
      },
      { name: "Round 1" },
      "https://tli.example.org",
    );
    const bytes = await renderCertificatePdf(content);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect([width, height]).toEqual(A4_LANDSCAPE);
    expect(doc.getAuthor()).toBe("Toastmasters Leadership Institute");
  });
});
