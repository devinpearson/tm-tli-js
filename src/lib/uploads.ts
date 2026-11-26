/**
 * Uploaded files: lesson videos, their WebVTT captions, and module or lesson downloads that admins upload from the course
 * editor. The bytes live on the uploads volume (UPLOADS_DIR, read in
 * src/app/api/admin/uploads/storage.ts) under a random `storedName`; the app serves them to
 * signed-in users at `/uploads/<storedName>` (src/app/uploads/[name]/route.ts), which is what the
 * lesson and module URL fields store.
 *
 * This module is the pure part (which files are allowed, names, ranges, sizes, audit summaries).
 * It has no Node or Prisma imports, so the editor's client components can use it too.
 */

export type UploadKind = "video" | "captions" | "document" | "image";

/**
 * What an upload is for: the video field takes only videos, the captions field only WebVTT files,
 * download fields documents and images.
 */
export type UploadPurpose = "video" | "captions" | "file";

export type UploadType = {
  extension: string;
  contentType: string;
  kind: UploadKind;
  /** Largest file accepted, in bytes. */
  maxBytes: number;
  label: string;
};

const MB = 1024 * 1024;

export const UPLOAD_TYPES: Record<string, UploadType> = {
  mp4: {
    extension: "mp4",
    contentType: "video/mp4",
    kind: "video",
    maxBytes: 500 * MB,
    label: "MP4 video",
  },
  vtt: {
    extension: "vtt",
    contentType: "text/vtt; charset=utf-8",
    kind: "captions",
    maxBytes: 1 * MB,
    label: "WebVTT captions",
  },
  pdf: {
    extension: "pdf",
    contentType: "application/pdf",
    kind: "document",
    maxBytes: 25 * MB,
    label: "PDF",
  },
  docx: {
    extension: "docx",
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    kind: "document",
    maxBytes: 25 * MB,
    label: "Word document",
  },
  pptx: {
    extension: "pptx",
    contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kind: "document",
    maxBytes: 25 * MB,
    label: "PowerPoint presentation",
  },
  xlsx: {
    extension: "xlsx",
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    kind: "document",
    maxBytes: 25 * MB,
    label: "Excel spreadsheet",
  },
  png: {
    extension: "png",
    contentType: "image/png",
    kind: "image",
    maxBytes: 10 * MB,
    label: "PNG image",
  },
  jpg: {
    extension: "jpg",
    contentType: "image/jpeg",
    kind: "image",
    maxBytes: 10 * MB,
    label: "JPEG image",
  },
};

/** The largest upload of any type: requests declaring more are refused before reading. */
export const MAX_UPLOAD_BYTES = Math.max(
  ...Object.values(UPLOAD_TYPES).map((type) => type.maxBytes),
);

/** The kinds each purpose accepts. */
export const PURPOSE_KINDS: Record<UploadPurpose, UploadKind[]> = {
  video: ["video"],
  captions: ["captions"],
  file: ["document", "image"],
};

export function parsePurpose(value: string | null | undefined): UploadPurpose | null {
  return value === "video" || value === "captions" || value === "file" ? value : null;
}

/** The largest upload a purpose accepts. */
export function maxBytesFor(purpose: UploadPurpose): number {
  return Math.max(
    ...Object.values(UPLOAD_TYPES)
      .filter((type) => PURPOSE_KINDS[purpose].includes(type.kind))
      .map((type) => type.maxBytes),
  );
}

/** The `accept` attribute of the file picker for a purpose (a hint only; the server sniffs). */
export function acceptAttribute(purpose: UploadPurpose): string {
  return (
    Object.values(UPLOAD_TYPES)
      .filter((type) => PURPOSE_KINDS[purpose].includes(type.kind))
      // A MIME type with parameters isn't valid in `accept`; "text/vtt" is.
      .flatMap((type) => [`.${type.extension}`, type.contentType.split(";")[0]])
      .concat(purpose === "file" ? [".jpeg"] : [])
      .join(",")
  );
}

/** "MP4 video (up to 500 MB)", for hints and refusals. */
export function allowedTypesText(purpose: UploadPurpose): string {
  return Object.values(UPLOAD_TYPES)
    .filter((type) => PURPOSE_KINDS[purpose].includes(type.kind))
    .map((type) => `${type.label} (up to ${formatBytes(type.maxBytes)})`)
    .join(", ");
}

// --- Sniffing ---------------------------------------------------------------------------------

/** How many leading bytes sniffUploadType wants (it works with fewer when the file is shorter). */
export const SNIFF_BYTES = 64;

// ISO base media brands that browsers play as MP4. QuickTime ("qt  ") and HEIF images ("heic",
// "mif1", "avif"…) also start with an ftyp box, and are refused unless they list one of these.
const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso3",
  "iso4",
  "iso5",
  "iso6",
  "iso7",
  "iso8",
  "iso9",
  "mp41",
  "mp42",
  "mp71",
  "avc1",
  "M4V ",
  "M4VH",
  "M4VP",
  "dash",
  "mmp4",
  "MSNV",
  "NDAS",
  "XAVC",
  "f4v ",
]);

const OFFICE_EXTENSIONS = new Set(["docx", "pptx", "xlsx"]);

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

/**
 * A WebVTT file starts with "WEBVTT" (after an optional UTF-8 byte order mark), then a space, a
 * tab, a line break or the end of the file (the WebVTT spec's file signature).
 */
export function isWebVtt(bytes: Uint8Array): boolean {
  const start = startsWith(bytes, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  if (ascii(bytes, start, start + 6) !== "WEBVTT") return false;
  const next = bytes[start + 6];
  return next === undefined || next === 0x20 || next === 0x09 || next === 0x0a || next === 0x0d;
}

function isMp4(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || ascii(bytes, 4, 8) !== "ftyp") return false;
  const boxSize = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  // Major brand, then (after the 4-byte minor version) the compatible brands.
  const brands = [ascii(bytes, 8, 12)];
  const end = Math.min(bytes.length, Math.max(boxSize, 16));
  for (let offset = 16; offset + 4 <= end; offset += 4)
    brands.push(ascii(bytes, offset, offset + 4));
  return brands.some((brand) => MP4_BRANDS.has(brand));
}

/** The extension of a file name, lower-case, without the dot ("" when there is none). */
export function extensionOf(fileName: string): string {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(fileName.trim());
  return match ? match[1].toLowerCase() : "";
}

/**
 * The type of an upload from its first bytes (SNIFF_BYTES of them, or the whole file if shorter).
 * The client's Content-Type is never trusted, and the file name only matters for Office files:
 * they are ZIP archives, so the bytes prove it's a ZIP and the extension says which kind.
 * Returns null for anything else.
 */
export function sniffUploadType(bytes: Uint8Array, originalName: string): UploadType | null {
  if (isMp4(bytes)) return UPLOAD_TYPES.mp4;
  if (isWebVtt(bytes)) return UPLOAD_TYPES.vtt;
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return UPLOAD_TYPES.pdf; // %PDF-
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return UPLOAD_TYPES.png;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return UPLOAD_TYPES.jpg;
  // PK\x03\x04: a ZIP's first local file header (an empty ZIP, PK\x05\x06, is no document).
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    const extension = extensionOf(originalName);
    if (OFFICE_EXTENSIONS.has(extension)) return UPLOAD_TYPES[extension];
  }
  return null;
}

/** Why a file was refused, for the admin. */
export function unsupportedTypeMessage(purpose: UploadPurpose, bytes?: Uint8Array): string {
  if (
    bytes &&
    bytes.length >= 12 &&
    ascii(bytes, 4, 8) === "ftyp" &&
    ascii(bytes, 8, 12) === "qt  "
  ) {
    return "This is a QuickTime (.mov) file, which not every browser plays. Export it as MP4 (H.264) and upload that.";
  }
  if (purpose === "captions") {
    return `That isn't a WebVTT captions file (it must start with "WEBVTT"). Allowed: ${allowedTypesText(purpose)}.`;
  }
  return `That file type can't be uploaded here. Allowed: ${allowedTypesText(purpose)}.`;
}

// --- Names ------------------------------------------------------------------------------------

const STORED_NAME = new RegExp(`^[a-f0-9]{32}\\.(${Object.keys(UPLOAD_TYPES).join("|")})$`);

/** A random stored name with the type's extension, e.g. "3f9c…e1.mp4". */
export function newStoredName(type: UploadType): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex}.${type.extension}`;
}

/** True only for names newStoredName makes: no paths, dots, case changes or other extensions. */
export function isValidStoredName(name: string): boolean {
  return STORED_NAME.test(name);
}

/** The type of a stored file, from its (validated) extension. */
export function typeOfStoredName(name: string): UploadType | null {
  if (!isValidStoredName(name)) return null;
  return UPLOAD_TYPES[extensionOf(name)] ?? null;
}

export const UPLOADS_PATH = "/uploads/";

/** The site path that lesson and module URL fields store. */
export function uploadUrl(storedName: string): string {
  return `${UPLOADS_PATH}${storedName}`;
}

const UPLOAD_URL_PATTERN = /\/uploads\/([a-f0-9]{32}\.[a-z0-9]+)(?:[?#]|$)/;

/**
 * The stored name an editor URL points at: "/uploads/<name>" or a full link to this site's
 * uploads ("https://…/uploads/<name>"). Null for anything else.
 */
export function storedNameFromUrl(url: string | null | undefined): string | null {
  const match = UPLOAD_URL_PATTERN.exec(url?.trim() ?? "");
  return match && isValidStoredName(match[1]) ? match[1] : null;
}

/**
 * The uploader's file name as kept in the database and offered when downloading: no folders,
 * control characters or quotes, at most 200 characters.
 */
export function cleanOriginalName(name: string | null | undefined): string {
  const base = (name ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .replace(/[\p{Cc}"]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return cleaned || "file";
}

/** Content-Disposition: videos, captions and images are shown inline, documents download. */
export function contentDisposition(type: UploadType, originalName: string): string {
  const disposition = type.kind === "document" ? "attachment" : "inline";
  const name = cleanOriginalName(originalName);
  const fallback = name.replace(/[^\x20-\x7e]/g, "_").replace(/[\\%]/g, "_");
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

// --- Ranges -----------------------------------------------------------------------------------

export type RangeRequest =
  | { kind: "full" }
  | { kind: "partial"; start: number; end: number }
  | { kind: "unsatisfiable" };

/**
 * Reads a `Range` header for a file of `size` bytes (RFC 9110 §14). One range only: a missing,
 * malformed or multi-range header gets the whole file (200), which the RFC allows. `end` is
 * inclusive, as in Content-Range.
 */
export function parseRange(header: string | null | undefined, size: number): RangeRequest {
  const value = header?.trim();
  if (!value) return { kind: "full" };
  const match = /^bytes\s*=\s*(\d*)\s*-\s*(\d*)$/i.exec(value);
  if (!match) return { kind: "full" };
  const [, first, last] = match;
  if (!first && !last) return { kind: "full" };

  if (!first) {
    // Suffix range: the last N bytes.
    const suffix = Number(last);
    if (!Number.isSafeInteger(suffix)) return { kind: "full" };
    if (suffix === 0 || size === 0) return { kind: "unsatisfiable" };
    return { kind: "partial", start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(first);
  const end = last ? Number(last) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return { kind: "full" };
  if (last && end < start) return { kind: "full" };
  if (start >= size) return { kind: "unsatisfiable" };
  return { kind: "partial", start, end: Math.min(end, size - 1) };
}

/** A strong ETag for a stored file (they never change, so size and time identify the bytes). */
export function uploadEtag(size: number, modifiedMs: number): string {
  return `"${size.toString(16)}-${Math.floor(modifiedMs).toString(16)}"`;
}

/** True when an If-None-Match header lists this ETag (or is "*"). Weak comparison, as the RFC says. */
export function etagMatches(header: string | null | undefined, etag: string): boolean {
  if (!header) return false;
  const bare = etag.replace(/^W\//, "");
  return header
    .split(",")
    .map((tag) => tag.trim())
    .some((tag) => tag === "*" || tag.replace(/^W\//, "") === bare);
}

/**
 * Whether a range request may be honoured given its If-Range header: only when the client's copy
 * is this one (same strong ETag, or a date no older than the file's modification time).
 */
export function ifRangeAllows(
  header: string | null | undefined,
  etag: string,
  modified: Date,
): boolean {
  const value = header?.trim();
  if (!value) return true;
  if (value.startsWith('"') || value.startsWith("W/")) return value === etag;
  const date = Date.parse(value);
  return Number.isFinite(date) && Math.floor(modified.getTime() / 1000) <= Math.floor(date / 1000);
}

// --- Display and audit ------------------------------------------------------------------------

/** "12.3 MB", "640 KB", "18 bytes". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} byte${bytes === 1 ? "" : "s"}`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = value >= 100 || Number.isInteger(value) ? Math.round(value) : value.toFixed(1);
  return `${rounded} ${units[unit]}`;
}

/** Where an upload is used, as the uploads page lists it. */
export type UploadUse = {
  courseId: string;
  courseTitle: string;
  /** e.g. `Lesson "Welcome" video` or `Module "Basics" download`. */
  place: string;
};

type LessonUrls = {
  title: string;
  videoUrl: string | null;
  captionsUrl?: string | null;
  resourceUrl: string | null;
  module: { course: { id: string; title: string } };
};
type ModuleUrls = {
  title: string;
  resourceUrl: string | null;
  course: { id: string; title: string };
};

/** Groups lesson and module URL fields by the upload they point at. */
export function collectUploadUses(
  lessons: LessonUrls[],
  modules: ModuleUrls[],
): Map<string, UploadUse[]> {
  const uses = new Map<string, UploadUse[]>();
  const add = (url: string | null, course: { id: string; title: string }, place: string) => {
    const name = storedNameFromUrl(url);
    if (!name) return;
    const list = uses.get(name) ?? [];
    list.push({ courseId: course.id, courseTitle: course.title, place });
    uses.set(name, list);
  };
  for (const lesson of lessons) {
    const course = lesson.module.course;
    add(lesson.videoUrl, course, `Lesson "${lesson.title}" video`);
    add(lesson.captionsUrl ?? null, course, `Lesson "${lesson.title}" captions`);
    add(lesson.resourceUrl, course, `Lesson "${lesson.title}" link`);
  }
  for (const module of modules) {
    add(module.resourceUrl, module.course, `Module "${module.title}" download`);
  }
  return uses;
}

export function uploadSummary(input: {
  originalName: string;
  storedName: string;
  sizeBytes: number;
}) {
  return `Uploaded "${input.originalName}" (${formatBytes(input.sizeBytes)}) as ${uploadUrl(input.storedName)}.`;
}

export function uploadDeleteSummary(input: {
  originalName: string;
  storedName: string;
  sizeBytes: number;
}) {
  return `Deleted the upload "${input.originalName}" (${formatBytes(input.sizeBytes)}, ${uploadUrl(input.storedName)}).`;
}

/** Why an upload can't be deleted yet. */
export function uploadInUseMessage(uses: UploadUse[]): string {
  const places = uses.map((use) => `${use.place} in "${use.courseTitle}"`);
  const shown = places.slice(0, 3).join("; ");
  const more = places.length > 3 ? `; and ${places.length - 3} more` : "";
  return `This file is still used: ${shown}${more}. Change those links first.`;
}
