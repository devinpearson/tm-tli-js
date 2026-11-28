import type { CourseCompletion, TrainingRound } from "@prisma/client";
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";

import { normalizeCertificateCode } from "@/lib/completions";
import { officerRolesOf } from "@/lib/officer-roles";
import { dateKey, getTimeZone, localDateKey } from "@/lib/training-rounds";

export const CERTIFICATE_ISSUER = "Toastmasters Leadership Institute";

type RoundLike = Pick<TrainingRound, "name" | "startsOn" | "endsOn">;

/**
 * "26 November 2026": the day the course was finished in the district's time zone (TLI_TIME_ZONE),
 * the same day club counting and the round lookup use, so a course finished just after midnight
 * in Johannesburg isn't dated the day before. Every page, the PDF and /verify call this.
 */
export function formatCertificateDate(date: Date, timeZone: string = getTimeZone()): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone,
  }).format(date);
}

/**
 * The training round whose first and last days (inclusive calendar dates) contain the day `date`
 * falls on in the district's time zone, as club counting decides it (roundForCompletion). If
 * rounds overlap, the one that started latest wins. Null when no round contains it.
 */
export function findRoundForDate<R extends RoundLike>(
  rounds: readonly R[],
  date: Date,
  timeZone: string = getTimeZone(),
): R | null {
  const day = localDateKey(date, timeZone);
  let match: R | null = null;
  for (const round of rounds) {
    if (dateKey(round.startsOn) <= day && day <= dateKey(round.endsOn)) {
      if (!match || round.startsOn > match.startsOn) match = round;
    }
  }
  return match;
}

/** Where anyone can check a code, e.g. https://tli.example.org/verify/TLI-7K3M-Q9TB. */
export function certificateVerifyUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/verify/${code}`;
}

export function certificatePdfFilename(code: string): string {
  return `tli-certificate-${code}.pdf`;
}

/**
 * The public origin for links printed on certificates: AUTH_URL when it is set (production sits
 * behind a proxy, so the request's own host can be an internal one), else the request's host.
 */
export function resolveAppOrigin(
  authUrl: string | undefined,
  host: string | null,
  forwardedProto: string | null,
): string {
  if (authUrl) {
    try {
      return new URL(authUrl).origin;
    } catch {
      // Fall through to the request's host.
    }
  }
  const proto = forwardedProto?.split(",")[0]?.trim() || "http";
  return `${proto}://${host ?? "localhost:3000"}`;
}

export type CertificateContent = {
  issuer: string;
  title: string;
  name: string;
  courseTitle: string;
  completedOn: string;
  roundName: string | null;
  /** "as Club Treasurer of The Breakfast Club Toastmasters"; null with neither (backlog 9.2). */
  earnedAs: string | null;
  code: string;
  verifyUrl: string;
};

/**
 * The office and club a completion was earned under, from its snapshot (backlog 9.2): "as Club
 * Treasurer of The Breakfast Club Toastmasters", "as Club Secretary and Club Treasurer of …",
 * "as Area Director", or "of Pinelands Club". Null when neither was given.
 */
export function certificateEarnedAs(
  completion: Partial<
    Pick<CourseCompletion, "officerRole" | "additionalOfficerRoles" | "clubName" | "clubNumber">
  >,
): string | null {
  const roles = officerRolesOf({
    officerRole: completion.officerRole,
    additionalOfficerRoles: completion.additionalOfficerRoles,
  }).filter((role) => role !== "Other");
  const club =
    completion.clubName?.trim() || (completion.clubNumber ? `Club #${completion.clubNumber}` : "");
  const office =
    roles.length > 1 ? `${roles.slice(0, -1).join(", ")} and ${roles.at(-1)}` : (roles[0] ?? "");
  if (office && club) return `as ${office} of ${club}`;
  if (office) return `as ${office}`;
  return club ? `of ${club}` : null;
}

/** Everything a certificate shows, for the page and the PDF alike. */
export function buildCertificateContent(
  completion: Pick<CourseCompletion, "name" | "courseTitle" | "completedAt" | "certificateCode"> &
    Partial<
      Pick<CourseCompletion, "officerRole" | "additionalOfficerRoles" | "clubName" | "clubNumber">
    >,
  round: Pick<TrainingRound, "name"> | null,
  origin: string,
): CertificateContent {
  return {
    issuer: CERTIFICATE_ISSUER,
    title: "Certificate of Completion",
    name: completion.name,
    courseTitle: completion.courseTitle,
    completedOn: formatCertificateDate(completion.completedAt),
    roundName: round?.name ?? null,
    earnedAs: certificateEarnedAs(completion),
    code: completion.certificateCode,
    verifyUrl: certificateVerifyUrl(origin, completion.certificateCode),
  };
}

export type PublicVerification = {
  name: string;
  courseTitle: string;
  completedOn: string;
  roundName: string | null;
};

/**
 * What /verify/<code> may show. Deliberately only these four fields: no email, member number,
 * club or district, because anyone holding the code can see the page.
 */
export function toPublicVerification(
  completion: Pick<CourseCompletion, "name" | "courseTitle" | "completedAt">,
  round: Pick<TrainingRound, "name"> | null,
): PublicVerification {
  return {
    name: completion.name,
    courseTitle: completion.courseTitle,
    completedOn: formatCertificateDate(completion.completedAt),
    roundName: round?.name ?? null,
  };
}

// Characters the PDF standard fonts (WinAnsi encoding) can draw beyond printable Latin-1.
const WIN_ANSI_EXTRAS = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

function isWinAnsi(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WIN_ANSI_EXTRAS.has(char)
  );
}

// Letters that don't decompose into a base letter plus an accent.
const LETTER_FALLBACKS: Record<string, string> = {
  Ł: "L",
  ł: "l",
  Đ: "D",
  đ: "d",
  Ħ: "H",
  ħ: "h",
  ı: "i",
};

/**
 * Makes text drawable with the PDF standard fonts (WinAnsi): letters outside it lose their accent
 * (ć becomes c, Ł becomes L) and anything else becomes "?". The HTML certificate shows the
 * original text.
 */
export function toWinAnsi(text: string): string {
  return Array.from(text.replace(/\s+/g, " ").trim())
    .map((char) => {
      if (isWinAnsi(char)) return char;
      if (LETTER_FALLBACKS[char]) return LETTER_FALLBACKS[char];
      const stripped = char.normalize("NFD").replace(/\p{M}/gu, "");
      return stripped && Array.from(stripped).every(isWinAnsi) ? stripped : "?";
    })
    .join("");
}

/** Splits text into lines no wider than maxWidth for the given measure (greedy, by word). */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ").filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** A4 landscape, in PDF points. */
export const A4_LANDSCAPE: [number, number] = [841.89, 595.28];

const INK = rgb(0.12, 0.14, 0.2);
const MUTED = rgb(0.38, 0.4, 0.45);
const RULE = rgb(0.55, 0.47, 0.32);

/** An A4 landscape PDF of the certificate: text and simple rules only, standard fonts. */
export async function renderCertificatePdf(content: CertificateContent): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${content.title}: ${toWinAnsi(content.courseTitle)}`);
  doc.setAuthor(CERTIFICATE_ISSUER);
  doc.setSubject(`Certificate ${content.code}`);
  doc.setCreator(CERTIFICATE_ISSUER);

  const page = doc.addPage(A4_LANDSCAPE);
  const { width, height } = page.getSize();
  const fonts = {
    serif: await doc.embedFont(StandardFonts.TimesRoman),
    serifBold: await doc.embedFont(StandardFonts.TimesRomanBold),
    serifItalic: await doc.embedFont(StandardFonts.TimesRomanItalic),
    sans: await doc.embedFont(StandardFonts.Helvetica),
  };

  // Double border.
  page.drawRectangle({
    x: 28,
    y: 28,
    width: width - 56,
    height: height - 56,
    borderColor: RULE,
    borderWidth: 2,
  });
  page.drawRectangle({
    x: 36,
    y: 36,
    width: width - 72,
    height: height - 72,
    borderColor: RULE,
    borderWidth: 0.6,
  });

  const maxWidth = width - 180;
  const centered = (text: string, y: number, font: PDFFont, size: number, color = INK) => {
    drawCentered(page, toWinAnsi(text), y, font, size, color);
  };
  const fitted = (text: string, font: PDFFont, size: number, min: number) => {
    let s = size;
    while (s > min && font.widthOfTextAtSize(text, s) > maxWidth) s -= 1;
    return s;
  };

  let y = height - 100;
  centered(content.issuer.toUpperCase(), y, fonts.serifBold, 15, MUTED);
  y -= 58;
  centered(content.title, y, fonts.serifItalic, 40);
  y -= 26;
  page.drawLine({
    start: { x: width / 2 - 120, y },
    end: { x: width / 2 + 120, y },
    thickness: 0.8,
    color: RULE,
  });

  y -= 40;
  centered("This certifies that", y, fonts.serif, 15, MUTED);
  y -= 44;
  const name = toWinAnsi(content.name);
  centered(name, y, fonts.serifBold, fitted(name, fonts.serifBold, 34, 18));
  y -= 36;
  centered("has completed the course", y, fonts.serif, 15, MUTED);

  const course = toWinAnsi(content.courseTitle);
  const courseSize = 22;
  const courseLines = wrapText(course, maxWidth, (s) =>
    fonts.serifBold.widthOfTextAtSize(s, courseSize),
  ).slice(0, 3);
  y -= 36;
  for (const line of courseLines) {
    centered(line, y, fonts.serifBold, courseSize);
    y -= courseSize + 6;
  }

  if (content.earnedAs) {
    const earned = toWinAnsi(content.earnedAs);
    const earnedLines = wrapText(earned, maxWidth, (s) =>
      fonts.serif.widthOfTextAtSize(s, 15),
    ).slice(0, 2);
    for (const line of earnedLines) {
      centered(line, y, fonts.serif, 15);
      y -= 21;
    }
  }

  y -= 10;
  centered(`on ${content.completedOn}`, y, fonts.serif, 15);
  if (content.roundName) {
    y -= 22;
    centered(`Training round: ${content.roundName}`, y, fonts.serif, 13, MUTED);
  }

  // Footer: code and where to check it.
  page.drawLine({
    start: { x: 90, y: 104 },
    end: { x: width - 90, y: 104 },
    thickness: 0.5,
    color: RULE,
  });
  centered(`Certificate code ${content.code}`, 82, fonts.sans, 10.5, INK);
  centered(`Verify at ${content.verifyUrl}`, 66, fonts.sans, 9.5, MUTED);

  return doc.save();
}

function drawCentered(
  page: PDFPage,
  text: string,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>,
) {
  const x = (page.getWidth() - font.widthOfTextAtSize(text, size)) / 2;
  page.drawText(text, { x, y, size, font, color });
}

// ---------------------------------------------------------------------------------------------
// Database access. @/lib/prisma is imported inside each function so the helpers above can be
// unit-tested without DATABASE_URL.

/** Training rounds are few (a couple a year); load them and match in memory. */
async function loadRounds() {
  const { prisma } = await import("@/lib/prisma");
  return prisma.trainingRound.findMany({
    select: { name: true, startsOn: true, endsOn: true },
    orderBy: { startsOn: "asc" },
  });
}

/** The learner's completions, newest first, each with the round it falls in. */
export async function listCertificatesForUser(userId: string) {
  const { prisma } = await import("@/lib/prisma");
  const [completions, rounds] = await Promise.all([
    prisma.courseCompletion.findMany({
      where: { userId },
      orderBy: { completedAt: "desc" },
      select: {
        certificateCode: true,
        courseTitle: true,
        completedAt: true,
        // What it counted for (src/lib/completion-impact.ts): the snapshot and the course kind.
        officerRole: true,
        additionalOfficerRoles: true,
        clubNumber: true,
        clubName: true,
        course: { select: { officerTraining: true } },
      },
    }),
    loadRounds(),
  ]);
  return completions.map(({ course, ...completion }) => ({
    ...completion,
    /** Null when the course has since been deleted. */
    officerTraining: course?.officerTraining ?? null,
    roundName: findRoundForDate(rounds, completion.completedAt)?.name ?? null,
  }));
}

/**
 * The completion behind a code, only if it belongs to `userId`. Null for a malformed code, an
 * unknown one or someone else's, so callers answer all three with the same 404.
 */
export async function getOwnCertificate(rawCode: string, userId: string) {
  const code = normalizeCertificateCode(rawCode);
  if (!code) return null;
  const { prisma } = await import("@/lib/prisma");
  const completion = await prisma.courseCompletion.findUnique({ where: { certificateCode: code } });
  if (!completion || completion.userId !== userId) return null;
  const rounds = await loadRounds();
  return { completion, round: findRoundForDate(rounds, completion.completedAt) };
}

// Never matches: it fails the certificate code pattern, so no row can have it.
const NO_SUCH_CODE = "TLI-INVALID-CODE";

/**
 * The public view of a code. A malformed code still runs the same lookup (with a code no row can
 * have), so malformed and unknown codes take the same time and give the same answer.
 */
export async function getPublicVerification(code: string | null) {
  const { prisma } = await import("@/lib/prisma");
  const completion = await prisma.courseCompletion.findUnique({
    where: { certificateCode: code ?? NO_SUCH_CODE },
    select: { name: true, courseTitle: true, completedAt: true },
  });
  if (!completion) return null;
  const rounds = await loadRounds();
  return toPublicVerification(completion, findRoundForDate(rounds, completion.completedAt));
}

/** The code of the learner's most recent completion of a course, if any. */
export async function getLatestCertificateCode(userId: string, courseId: string) {
  const { prisma } = await import("@/lib/prisma");
  const completion = await prisma.courseCompletion.findFirst({
    where: { userId, courseId },
    orderBy: { completedAt: "desc" },
    select: { certificateCode: true },
  });
  return completion?.certificateCode ?? null;
}

/** resolveAppOrigin for the current request (pages and route handlers). */
export async function getAppOrigin(): Promise<string> {
  const { headers } = await import("next/headers");
  const requestHeaders = await headers();
  return resolveAppOrigin(
    process.env.AUTH_URL,
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
    requestHeaders.get("x-forwarded-proto"),
  );
}
