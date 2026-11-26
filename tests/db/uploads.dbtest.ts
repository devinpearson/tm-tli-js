import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { DELETE as deleteUpload } from "@/app/api/admin/uploads/[uploadId]/route";
import { POST as postUpload } from "@/app/api/admin/uploads/file.upload/route";
import { GET as listUploads } from "@/app/api/admin/uploads/route";
import { GET as getFile, HEAD as headFile } from "@/app/uploads/[name]/route";
import { AUDIT_ACTIONS } from "@/lib/audit";

import {
  createAdmin,
  createCourse,
  createUser,
  prisma,
  request,
  routeParams,
  signIn,
  signOut,
} from "./helpers";

const dir = mkdtempSync(path.join(tmpdir(), "tli-uploads-"));
process.env.UPLOADS_DIR = dir;

beforeEach(() => {
  for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { force: true });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A minimal MP4 header (ftyp isom) followed by `size` filler bytes. */
function mp4(size = 1000): Uint8Array<ArrayBuffer> {
  const header = [0, 0, 0, 0x18, ..."ftypisom".split("").map((c) => c.charCodeAt(0))];
  header.push(0, 0, 2, 0, ..."isomavc1".split("").map((c) => c.charCodeAt(0)));
  const bytes = new Uint8Array(header.length + size);
  bytes.set(header);
  for (let i = header.length; i < bytes.length; i++) bytes[i] = i % 251;
  return bytes;
}

const pdf: Uint8Array<ArrayBuffer> = new TextEncoder().encode("%PDF-1.4\n% test file\n%%EOF\n");

function upload(
  body: BodyInit,
  options: { purpose?: string; name?: string | null; headers?: Record<string, string> } = {},
) {
  const { purpose = "video", name = "Welcome talk.mp4", headers = {} } = options;
  return postUpload(
    request(`/api/admin/uploads/file.upload?for=${purpose}`, {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        ...(name === null ? {} : { "x-upload-name": encodeURIComponent(name) }),
        ...headers,
      },
      body,
      // Required by fetch for a streamed body.
      duplex: "half",
    } as RequestInit),
  );
}

async function uploadAsAdmin(body: BodyInit, options: Parameters<typeof upload>[1] = {}) {
  const admin = await createAdmin();
  signIn(admin);
  const response = await upload(body, options);
  return { admin, response, body: await response.json() };
}

function serve(name: string, headers: Record<string, string> = {}, method = "GET") {
  const handler = method === "HEAD" ? headFile : getFile;
  return handler(request(`/uploads/${name}`, { method, headers }), routeParams({ name }));
}

/** Files left in the uploads folder (temporary .part files included). */
const filesOnDisk = () => readdirSync(dir).sort();

describe("POST /api/admin/uploads/file.upload", () => {
  test("only admins may upload", async () => {
    expect((await upload(mp4())).status).toBe(403);
    signIn(await createUser());
    expect((await upload(mp4())).status).toBe(403);
    expect(filesOnDisk()).toEqual([]);
  });

  test("streams an MP4 to disk, records it and audits it", async () => {
    const bytes = mp4(200_000);
    const { admin, response, body } = await uploadAsAdmin(bytes);
    expect(response.status).toBe(201);
    expect(body.storedName).toMatch(/^[a-f0-9]{32}\.mp4$/);
    expect(body.url).toBe(`/uploads/${body.storedName}`);
    expect(body.contentType).toBe("video/mp4");
    expect(body.sizeBytes).toBe(bytes.byteLength);
    expect(body.originalName).toBe("Welcome talk.mp4");

    expect(filesOnDisk()).toEqual([body.storedName]);
    expect(new Uint8Array(readFileSync(path.join(dir, body.storedName)))).toEqual(bytes);

    const row = await prisma.upload.findUniqueOrThrow({ where: { storedName: body.storedName } });
    expect(row.uploadedById).toBe(admin.id);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.uploadCreate },
    });
    expect(audit.actorId).toBe(admin.id);
    expect(audit.summary).toContain(body.storedName);
  });

  test("a body arriving in small chunks is sniffed once enough has arrived", async () => {
    const bytes = mp4(5000);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < bytes.length; offset += 7) {
          controller.enqueue(bytes.slice(offset, offset + 7));
        }
        controller.close();
      },
    });
    const { response, body } = await uploadAsAdmin(stream);
    expect(response.status).toBe(201);
    expect(new Uint8Array(readFileSync(path.join(dir, body.storedName)))).toEqual(bytes);
  });

  test("the type comes from the bytes, not the name or Content-Type", async () => {
    // HTML named .pdf and sent as application/pdf.
    const html = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");
    const { response, body } = await uploadAsAdmin(html, {
      purpose: "file",
      name: "notes.pdf",
      headers: { "content-type": "application/pdf" },
    });
    expect(response.status).toBe(415);
    expect(body.error).toContain("can't be uploaded");
    expect(filesOnDisk()).toEqual([]);
    expect(await prisma.upload.count()).toBe(0);
  });

  test("a PDF is a file, not a video, and is stored as .pdf", async () => {
    const { response } = await uploadAsAdmin(pdf, { purpose: "video", name: "x.mp4" });
    expect(response.status).toBe(415);
    const second = await upload(pdf, { purpose: "file", name: "Officer checklist.pdf" });
    expect(second.status).toBe(201);
    expect((await second.json()).storedName).toMatch(/\.pdf$/);
  });

  test("refuses a declared size over the limit before reading, and a body that grows past it", async () => {
    const { response } = await uploadAsAdmin(pdf, {
      purpose: "file",
      name: "big.pdf",
      headers: { "content-length": String(26 * 1024 * 1024) },
    });
    expect(response.status).toBe(413);

    // 26 MB of "PDF", streamed without a length: cut off at 25 MB and the partial file removed.
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent === 26) return controller.close();
        controller.enqueue(
          sent === 0 ? new Uint8Array([...pdf, ...chunk.slice(pdf.length)]) : chunk,
        );
        sent += 1;
      },
    });
    const streamed = await upload(stream, { purpose: "file", name: "big.pdf" });
    expect(streamed.status).toBe(413);
    expect((await streamed.json()).error).toContain("25 MB");
    expect(filesOnDisk()).toEqual([]);
    expect(await prisma.upload.count()).toBe(0);
  });

  test("an interrupted upload leaves nothing behind", async () => {
    let sent = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) return controller.error(new Error("connection reset"));
        controller.enqueue(mp4(1000));
        sent = true;
      },
    });
    const { response } = await uploadAsAdmin(stream);
    expect(response.status).toBe(500);
    expect(filesOnDisk()).toEqual([]);
    expect(await prisma.upload.count()).toBe(0);
  });

  test("refuses empty files, a missing name and an unknown purpose", async () => {
    const { response } = await uploadAsAdmin(new Uint8Array(0));
    expect(response.status).toBe(400);
    expect((await upload(mp4(), { name: null })).status).toBe(400);
    expect((await upload(mp4(), { purpose: "other" })).status).toBe(400);
    expect(filesOnDisk()).toEqual([]);
  });
});

describe("GET /uploads/<name>", () => {
  async function stored(
    bytes: Uint8Array<ArrayBuffer> = mp4(1000),
    options: Parameters<typeof upload>[1] = {},
  ) {
    const { body } = await uploadAsAdmin(bytes, options);
    return body.storedName as string;
  }

  test("signed-in users only", async () => {
    const name = await stored();
    signOut();
    const response = await serve(name);
    expect(response.status).toBe(401);
    signIn(await createUser());
    expect((await serve(name)).status).toBe(200);
  });

  test("serves the whole file with its type, validators and inline disposition", async () => {
    const bytes = mp4(1000);
    const name = await stored(bytes);
    signIn(await createUser());
    const response = await serve(name);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toStartWith("inline;");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("cache-control")).toStartWith("private");
    expect(response.headers.get("content-length")).toBe(String(bytes.length));
    expect(response.headers.get("etag")).toMatch(/^"/);
    expect(response.headers.get("last-modified")).toBeTruthy();
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  test("documents download under their original name", async () => {
    const name = await stored(pdf, { purpose: "file", name: "Officer checklist.pdf" });
    const response = await serve(name);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toStartWith(
      'attachment; filename="Officer checklist.pdf"',
    );
  });

  test("byte ranges for seeking: 206, suffix ranges and 416", async () => {
    const bytes = mp4(1000);
    const name = await stored(bytes);
    const size = bytes.length;

    const first = await serve(name, { range: "bytes=0-99" });
    expect(first.status).toBe(206);
    expect(first.headers.get("content-range")).toBe(`bytes 0-99/${size}`);
    expect(first.headers.get("content-length")).toBe("100");
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(bytes.slice(0, 100));

    const tail = await serve(name, { range: "bytes=-10" });
    expect(tail.status).toBe(206);
    expect(new Uint8Array(await tail.arrayBuffer())).toEqual(bytes.slice(size - 10));

    const open = await serve(name, { range: `bytes=${size - 5}-` });
    expect(open.headers.get("content-range")).toBe(`bytes ${size - 5}-${size - 1}/${size}`);

    const beyond = await serve(name, { range: `bytes=${size}-` });
    expect(beyond.status).toBe(416);
    expect(beyond.headers.get("content-range")).toBe(`bytes */${size}`);

    // A range for an older copy (If-Range doesn't match) gets the whole file.
    const stale = await serve(name, { range: "bytes=0-9", "if-range": '"old"' });
    expect(stale.status).toBe(200);
    await stale.arrayBuffer();
  });

  test("conditional requests and HEAD", async () => {
    const name = await stored();
    const etag = (await serve(name)).headers.get("etag") ?? "";
    const cached = await serve(name, { "if-none-match": etag });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe("");

    const head = await serve(name, { range: "bytes=0-9" }, "HEAD");
    expect(head.status).toBe(206);
    expect(head.headers.get("content-length")).toBe("10");
    expect(await head.text()).toBe("");
  });

  test("404 for bad names, unknown files and files without a record", async () => {
    signIn(await createUser());
    for (const name of [
      "..%2F..%2Fetc%2Fpasswd",
      "../x.mp4",
      "0123456789abcdef0123456789abcdef.exe",
    ]) {
      expect((await serve(name)).status).toBe(404);
    }
    expect((await serve("0123456789abcdef0123456789abcdef.mp4")).status).toBe(404);

    const name = await stored();
    await prisma.upload.delete({ where: { storedName: name } });
    expect((await serve(name)).status).toBe(404);
  });
});

describe("listing and deleting uploads", () => {
  test("lists uploads with where they're used; deleting is refused while in use", async () => {
    const { admin, body: video } = await uploadAsAdmin(mp4(1000));
    const course = await createCourse({
      title: "Uploads course",
      lessons: [{ title: "Welcome", videoUrl: video.url }],
    });
    const unused = await (await upload(pdf, { purpose: "file", name: "spare.pdf" })).json();

    signIn(await createUser());
    expect((await listUploads()).status).toBe(403);
    expect((await deleteUpload(request("/x"), routeParams({ uploadId: video.id }))).status).toBe(
      403,
    );

    signIn(admin);
    const list = await (await listUploads()).json();
    expect(list.uploads.map((item: { id: string }) => item.id)).toEqual([unused.id, video.id]);
    const listed = list.uploads.find((item: { id: string }) => item.id === video.id);
    expect(listed.uses).toEqual([
      { courseId: course.id, courseTitle: "Uploads course", place: 'Lesson "Welcome" video' },
    ]);
    expect(list.uploads[0].uses).toEqual([]);

    const refused = await deleteUpload(request("/x"), routeParams({ uploadId: video.id }));
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toContain('Lesson "Welcome" video in "Uploads course"');
    expect(existsSync(path.join(dir, video.storedName))).toBe(true);

    // Once the lesson links elsewhere, it can go: the file, the row, and an audit entry.
    await prisma.lesson.updateMany({ data: { videoUrl: "/videos/other.mp4" } });
    const deleted = await deleteUpload(request("/x"), routeParams({ uploadId: video.id }));
    expect(deleted.status).toBe(200);
    expect(existsSync(path.join(dir, video.storedName))).toBe(false);
    expect(await prisma.upload.findUnique({ where: { id: video.id } })).toBeNull();
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.uploadDelete },
    });
    expect(audit.summary).toContain(video.storedName);

    const again = await deleteUpload(request("/x"), routeParams({ uploadId: video.id }));
    expect(again.status).toBe(404);
  });

  test("module downloads and lesson links count as uses", async () => {
    const { body: file } = await uploadAsAdmin(pdf, { purpose: "file", name: "a.pdf" });
    const course = await createCourse({ lessons: [{ resourceUrl: file.url }] });
    await prisma.module.updateMany({
      where: { courseId: course.id },
      data: { resourceUrl: `https://tli.example${file.url}` },
    });
    const list = await (await listUploads()).json();
    expect(list.uploads[0].uses.map((use: { place: string }) => use.place)).toEqual([
      'Lesson "Lesson 1" link',
      'Module "Module 1" download',
    ]);
  });
});
