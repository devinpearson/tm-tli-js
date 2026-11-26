import { describe, expect, test } from "bun:test";

import {
  acceptAttribute,
  cleanOriginalName,
  collectUploadUses,
  contentDisposition,
  etagMatches,
  formatBytes,
  ifRangeAllows,
  isValidStoredName,
  isWebVtt,
  MAX_UPLOAD_BYTES,
  maxBytesFor,
  newStoredName,
  PURPOSE_KINDS,
  parsePurpose,
  parseRange,
  sniffUploadType,
  storedNameFromUrl,
  typeOfStoredName,
  UPLOAD_TYPES,
  unsupportedTypeMessage,
  uploadDeleteSummary,
  uploadEtag,
  uploadInUseMessage,
  uploadSummary,
  uploadUrl,
} from "./uploads";

const MB = 1024 * 1024;

function bytes(...parts: (string | number[])[]): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === "string") for (const char of part) out.push(char.charCodeAt(0));
    else out.push(...part);
  }
  return new Uint8Array(out);
}

/** An ftyp box: size, "ftyp", major brand, minor version, compatible brands. */
function ftyp(major: string, compatible: string[] = []): Uint8Array {
  const size = 16 + compatible.length * 4;
  return bytes([0, 0, 0, size], "ftyp", major, [0, 0, 2, 0], ...compatible, [0, 0, 0, 8], "free");
}

describe("WebVTT captions", () => {
  const text = (value: string) => new TextEncoder().encode(value);

  test("a file starting with the WEBVTT signature is captions, served as text/vtt", () => {
    for (const start of [
      "WEBVTT\n\n00:00.000 --> 00:02.000\nHi",
      "WEBVTT",
      "WEBVTT - Title\n",
      "WEBVTT\r\n",
      "WEBVTT\tx",
    ]) {
      expect(isWebVtt(text(start))).toBe(true);
      expect(sniffUploadType(text(start), "anything.txt")).toBe(UPLOAD_TYPES.vtt);
    }
    // With a UTF-8 byte order mark.
    expect(isWebVtt(new Uint8Array([0xef, 0xbb, 0xbf, ...text("WEBVTT\n")]))).toBe(true);
    expect(UPLOAD_TYPES.vtt.contentType).toBe("text/vtt; charset=utf-8");
    expect(UPLOAD_TYPES.vtt.maxBytes).toBe(1 * MB);
    expect(typeOfStoredName("0123456789abcdef0123456789abcdef.vtt")).toBe(UPLOAD_TYPES.vtt);
  });

  test("anything else is refused, with a message about the signature", () => {
    for (const start of [
      "WEBVTTX",
      " WEBVTT",
      "webvtt\n",
      "1\n00:00:00,000 --> 00:00:02,000",
      "<html>WEBVTT",
    ]) {
      expect(isWebVtt(text(start))).toBe(false);
      expect(sniffUploadType(text(start), "captions.vtt")).toBeNull();
    }
    expect(unsupportedTypeMessage("captions")).toContain('must start with "WEBVTT"');
  });

  test("captions only for the captions field", () => {
    expect(PURPOSE_KINDS.captions).toEqual(["captions"]);
    expect(PURPOSE_KINDS.file).not.toContain("captions");
    expect(PURPOSE_KINDS.video).not.toContain("captions");
  });

  test("a lesson's captions count as a use", () => {
    const vtt = "0123456789abcdef0123456789abcdef.vtt";
    const uses = collectUploadUses(
      [
        {
          title: "Welcome",
          videoUrl: null,
          captionsUrl: `/uploads/${vtt}`,
          resourceUrl: null,
          module: { course: { id: "c1", title: "C" } },
        },
      ],
      [],
    );
    expect(uses.get(vtt)?.map((use) => use.place)).toEqual(['Lesson "Welcome" captions']);
  });
});

describe("sniffUploadType", () => {
  test("MP4 by its ftyp box and brand, whatever the name says", () => {
    expect(sniffUploadType(ftyp("isom", ["isom", "iso2", "avc1", "mp41"]), "x.txt")).toBe(
      UPLOAD_TYPES.mp4,
    );
    expect(sniffUploadType(ftyp("mp42", ["mp42", "isom"]), "clip")).toBe(UPLOAD_TYPES.mp4);
    // A less common major brand that lists an MP4 brand as compatible.
    expect(sniffUploadType(ftyp("XYZW", ["mp41"]), "clip.mp4")).toBe(UPLOAD_TYPES.mp4);
  });

  test("refuses QuickTime and HEIF images, which also start with ftyp", () => {
    const mov = ftyp("qt  ", ["qt  "]);
    expect(sniffUploadType(mov, "clip.mp4")).toBeNull();
    expect(unsupportedTypeMessage("video", mov)).toContain("QuickTime");
    expect(sniffUploadType(ftyp("heic", ["mif1", "heic"]), "photo.mp4")).toBeNull();
  });

  test("PDF, PNG and JPEG by their signatures", () => {
    expect(sniffUploadType(bytes("%PDF-1.7\n"), "a.bin")).toBe(UPLOAD_TYPES.pdf);
    expect(sniffUploadType(bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), "a.pdf")).toBe(
      UPLOAD_TYPES.png,
    );
    expect(sniffUploadType(bytes([0xff, 0xd8, 0xff, 0xe0]), "a")).toBe(UPLOAD_TYPES.jpg);
  });

  test("Office files are ZIPs: the bytes prove the ZIP, the extension the kind", () => {
    const zip = bytes("PK", [3, 4, 20, 0]);
    expect(sniffUploadType(zip, "Agenda.DOCX")).toBe(UPLOAD_TYPES.docx);
    expect(sniffUploadType(zip, "slides.pptx")).toBe(UPLOAD_TYPES.pptx);
    expect(sniffUploadType(zip, "budget.xlsx")).toBe(UPLOAD_TYPES.xlsx);
    expect(sniffUploadType(zip, "archive.zip")).toBeNull();
    // A .docx name on bytes that aren't a ZIP.
    expect(sniffUploadType(bytes("hello world"), "agenda.docx")).toBeNull();
  });

  test("refuses HTML, SVG, scripts, text and too-short files", () => {
    for (const content of ["<!doctype html><script>", "<svg xmlns=", "#!/bin/sh", "plain text"]) {
      expect(sniffUploadType(bytes(content), "file.pdf")).toBeNull();
    }
    expect(sniffUploadType(bytes("%PD"), "a.pdf")).toBeNull();
    expect(sniffUploadType(new Uint8Array(0), "a.mp4")).toBeNull();
    expect(unsupportedTypeMessage("file")).toContain("PDF (up to 25 MB)");
  });
});

describe("limits and purposes", () => {
  test("per type and per purpose", () => {
    expect(UPLOAD_TYPES.mp4.maxBytes).toBe(500 * MB);
    expect(UPLOAD_TYPES.pdf.maxBytes).toBe(25 * MB);
    expect(UPLOAD_TYPES.png.maxBytes).toBe(10 * MB);
    expect(MAX_UPLOAD_BYTES).toBe(500 * MB);
    expect(maxBytesFor("video")).toBe(500 * MB);
    expect(maxBytesFor("file")).toBe(25 * MB);
    expect(maxBytesFor("captions")).toBe(1 * MB);
  });

  test("parsePurpose and the file picker's accept list", () => {
    expect(parsePurpose("video")).toBe("video");
    expect(parsePurpose("file")).toBe("file");
    expect(parsePurpose("other")).toBeNull();
    expect(parsePurpose(null)).toBeNull();
    expect(acceptAttribute("video")).toBe(".mp4,video/mp4");
    expect(acceptAttribute("file")).toContain(".pdf");
    expect(acceptAttribute("file")).not.toContain(".mp4");
    expect(parsePurpose("captions")).toBe("captions");
    expect(acceptAttribute("captions")).toBe(".vtt,text/vtt");
    expect(acceptAttribute("file")).not.toContain(".vtt");
  });
});

describe("stored names", () => {
  test("random, with the type's extension, and valid", () => {
    const a = newStoredName(UPLOAD_TYPES.mp4);
    const b = newStoredName(UPLOAD_TYPES.mp4);
    expect(a).toMatch(/^[a-f0-9]{32}\.mp4$/);
    expect(a).not.toBe(b);
    expect(isValidStoredName(a)).toBe(true);
    expect(typeOfStoredName(a)).toBe(UPLOAD_TYPES.mp4);
  });

  test("refuses traversal and anything else newStoredName wouldn't make", () => {
    const hex = "0123456789abcdef0123456789abcdef";
    for (const name of [
      "../secret.mp4",
      `..%2f${hex}.mp4`,
      `${hex}.MP4`,
      `${hex.toUpperCase()}.mp4`,
      `${hex}.exe`,
      `${hex}.mp4.html`,
      `${hex}`,
      `.${hex}.part`,
      `${hex.slice(1)}.mp4`,
      `${hex}.mp4/`,
      `${hex}.mp4\n`,
      "",
    ]) {
      expect(isValidStoredName(name)).toBe(false);
      expect(typeOfStoredName(name)).toBeNull();
    }
    expect(isValidStoredName(`${hex}.pdf`)).toBe(true);
  });

  test("URLs: the stored name in a site path or a full link", () => {
    const name = "0123456789abcdef0123456789abcdef.pdf";
    expect(uploadUrl(name)).toBe(`/uploads/${name}`);
    expect(storedNameFromUrl(`/uploads/${name}`)).toBe(name);
    expect(storedNameFromUrl(` https://tli.example/uploads/${name}?x=1 `)).toBe(name);
    expect(storedNameFromUrl("/files/checklist.pdf")).toBeNull();
    expect(storedNameFromUrl(`/uploads/${name}x`)).toBeNull();
    expect(storedNameFromUrl(null)).toBeNull();
  });

  test("original names lose folders, control characters and quotes", () => {
    expect(cleanOriginalName("C:\\Users\\me\\Club Agenda.docx")).toBe("Club Agenda.docx");
    expect(cleanOriginalName('../../a"b\n.pdf')).toBe("ab.pdf");
    expect(cleanOriginalName("   ")).toBe("file");
    expect(cleanOriginalName("x".repeat(300))).toHaveLength(200);
  });

  test("Content-Disposition: documents download, videos and images play inline", () => {
    expect(contentDisposition(UPLOAD_TYPES.pdf, "Officer checklist.pdf")).toBe(
      `attachment; filename="Officer checklist.pdf"; filename*=UTF-8''Officer%20checklist.pdf`,
    );
    expect(contentDisposition(UPLOAD_TYPES.mp4, "Welcome.mp4")).toStartWith("inline;");
    expect(contentDisposition(UPLOAD_TYPES.png, "a.png")).toStartWith("inline;");
    expect(contentDisposition(UPLOAD_TYPES.docx, "Agenda – Zoë.docx")).toBe(
      `attachment; filename="Agenda _ Zo_.docx"; filename*=UTF-8''Agenda%20%E2%80%93%20Zo%C3%AB.docx`,
    );
  });
});

describe("parseRange", () => {
  const size = 1000;

  test("no header, other units, malformed or several ranges: the whole file", () => {
    for (const header of [
      null,
      "",
      "items=0-10",
      "bytes=abc",
      "bytes=-",
      "bytes=0-1,5-9",
      "bytes=9-5",
    ]) {
      expect(parseRange(header, size)).toEqual({ kind: "full" });
    }
  });

  test("first-last, open-ended and suffix ranges", () => {
    expect(parseRange("bytes=0-99", size)).toEqual({ kind: "partial", start: 0, end: 99 });
    expect(parseRange("bytes=500-", size)).toEqual({ kind: "partial", start: 500, end: 999 });
    expect(parseRange("bytes=0-", size)).toEqual({ kind: "partial", start: 0, end: 999 });
    expect(parseRange("bytes=-100", size)).toEqual({ kind: "partial", start: 900, end: 999 });
    expect(parseRange("bytes=-5000", size)).toEqual({ kind: "partial", start: 0, end: 999 });
    // A last byte past the end is cut to the end.
    expect(parseRange("bytes=990-5000", size)).toEqual({ kind: "partial", start: 990, end: 999 });
    expect(parseRange("BYTES = 1-1", size)).toEqual({ kind: "partial", start: 1, end: 1 });
  });

  test("unsatisfiable: starts past the end, empty suffix, empty file", () => {
    expect(parseRange("bytes=1000-", size)).toEqual({ kind: "unsatisfiable" });
    expect(parseRange("bytes=2000-3000", size)).toEqual({ kind: "unsatisfiable" });
    expect(parseRange("bytes=-0", size)).toEqual({ kind: "unsatisfiable" });
    expect(parseRange("bytes=0-", 0)).toEqual({ kind: "unsatisfiable" });
  });

  test("numbers too large to be exact are ignored", () => {
    expect(parseRange("bytes=99999999999999999999-", size)).toEqual({ kind: "full" });
  });
});

describe("validators", () => {
  const modified = new Date("2026-11-26T10:00:00.500Z");
  const etag = uploadEtag(1000, modified.getTime());

  test("the ETag changes with size and time", () => {
    expect(etag).toMatch(/^"[0-9a-f]+-[0-9a-f]+"$/);
    expect(uploadEtag(1001, modified.getTime())).not.toBe(etag);
  });

  test("If-None-Match", () => {
    expect(etagMatches(etag, etag)).toBe(true);
    expect(etagMatches(`"other", W/${etag}`, etag)).toBe(true);
    expect(etagMatches("*", etag)).toBe(true);
    expect(etagMatches('"other"', etag)).toBe(false);
    expect(etagMatches(null, etag)).toBe(false);
  });

  test("If-Range: the same ETag, or a date no older than the file", () => {
    expect(ifRangeAllows(null, etag, modified)).toBe(true);
    expect(ifRangeAllows(etag, etag, modified)).toBe(true);
    expect(ifRangeAllows('"stale"', etag, modified)).toBe(false);
    expect(ifRangeAllows(`W/${etag}`, etag, modified)).toBe(false);
    expect(ifRangeAllows(modified.toUTCString(), etag, modified)).toBe(true);
    expect(ifRangeAllows("Tue, 01 Jan 2019 00:00:00 GMT", etag, modified)).toBe(false);
    expect(ifRangeAllows("not a date", etag, modified)).toBe(false);
  });
});

describe("display and audit", () => {
  test("formatBytes", () => {
    expect(formatBytes(1)).toBe("1 byte");
    expect(formatBytes(18)).toBe("18 bytes");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(25 * MB)).toBe("25 MB");
    expect(formatBytes(123.4 * MB)).toBe("123 MB");
    expect(formatBytes(2.25 * 1024 * MB)).toBe("2.3 GB");
  });

  const course = { id: "c1", title: "Club Officer Essentials" };
  const video = "0123456789abcdef0123456789abcdef.mp4";
  const pdf = "fedcba9876543210fedcba9876543210.pdf";

  test("collectUploadUses finds lesson videos, lesson links and module downloads", () => {
    const uses = collectUploadUses(
      [
        {
          title: "Welcome",
          videoUrl: `/uploads/${video}`,
          resourceUrl: `/uploads/${pdf}`,
          module: { course },
        },
        { title: "Other", videoUrl: "/videos/a.mp4", resourceUrl: null, module: { course } },
      ],
      [{ title: "Basics", resourceUrl: `/uploads/${pdf}`, course }],
    );
    expect(uses.get(video)).toEqual([
      { courseId: "c1", courseTitle: course.title, place: 'Lesson "Welcome" video' },
    ]);
    expect(uses.get(pdf)?.map((use) => use.place)).toEqual([
      'Lesson "Welcome" link',
      'Module "Basics" download',
    ]);
    expect(uses.size).toBe(2);
  });

  test("summaries and the in-use refusal", () => {
    const upload = { originalName: "Welcome.mp4", storedName: video, sizeBytes: 3 * MB };
    expect(uploadSummary(upload)).toBe(`Uploaded "Welcome.mp4" (3 MB) as /uploads/${video}.`);
    expect(uploadDeleteSummary(upload)).toBe(
      `Deleted the upload "Welcome.mp4" (3 MB, /uploads/${video}).`,
    );
    const place = (n: number) => ({
      courseId: "c",
      courseTitle: "T",
      place: `Lesson "${n}" video`,
    });
    expect(uploadInUseMessage([place(1)])).toBe(
      `This file is still used: Lesson "1" video in "T". Change those links first.`,
    );
    expect(uploadInUseMessage([1, 2, 3, 4, 5].map(place))).toContain("; and 2 more.");
  });
});
