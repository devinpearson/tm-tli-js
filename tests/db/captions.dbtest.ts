import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { PATCH as patchLesson } from "@/app/api/admin/lessons/[lessonId]/route";
import { POST as createLesson } from "@/app/api/admin/modules/[moduleId]/lessons/route";
import { DELETE as deleteUpload } from "@/app/api/admin/uploads/[uploadId]/route";
import { POST as postUpload } from "@/app/api/admin/uploads/file.upload/route";
import { GET as getFile } from "@/app/uploads/[name]/route";

import {
  createAdmin,
  createCourse,
  createUser,
  jsonRequest,
  prisma,
  request,
  routeParams,
  signIn,
  signOut,
} from "./helpers";

const dir = mkdtempSync(path.join(tmpdir(), "tli-captions-"));
process.env.UPLOADS_DIR = dir;

beforeEach(() => {
  for (const name of readdirSync(dir)) rmSync(path.join(dir, name), { force: true });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const VTT = "WEBVTT\n\n00:00.000 --> 00:02.000\nWelcome to the course.\n";
const text = (value: string) => new TextEncoder().encode(value);

function upload(body: BodyInit, purpose: string, name: string) {
  return postUpload(
    request(`/api/admin/uploads/file.upload?for=${purpose}`, {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-upload-name": encodeURIComponent(name),
      },
      body,
      duplex: "half",
    } as RequestInit),
  );
}

describe("WebVTT caption uploads", () => {
  test("a .vtt file uploads for captions and is served as text/vtt to signed-in users", async () => {
    signIn(await createAdmin());
    const response = await upload(text(VTT), "captions", "Welcome.vtt");
    expect(response.status).toBe(201);
    const saved = await response.json();
    expect(saved.storedName).toMatch(/^[a-f0-9]{32}\.vtt$/);
    expect(saved.contentType).toBe("text/vtt; charset=utf-8");
    expect(saved.url).toBe(`/uploads/${saved.storedName}`);

    signIn(await createUser());
    const served = await getFile(
      request(saved.url),
      routeParams({ name: saved.storedName as string }),
    );
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("text/vtt; charset=utf-8");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(served.headers.get("content-disposition")).toStartWith("inline;");
    expect(await served.text()).toBe(VTT);

    signOut();
    const signedOut = await getFile(
      request(saved.url),
      routeParams({ name: saved.storedName as string }),
    );
    expect(signedOut.status).toBe(401);
  });

  test("the captions field takes only WebVTT, and other fields don't take it", async () => {
    signIn(await createAdmin());
    // An SRT file (no WEBVTT signature), even named .vtt.
    const srt = await upload(text("1\n00:00:00,000 --> 00:00:02,000\nHi\n"), "captions", "a.vtt");
    expect(srt.status).toBe(415);
    expect((await srt.json()).error).toContain('must start with "WEBVTT"');
    // A PDF for captions; a VTT as a download or as the video.
    expect((await upload(text("%PDF-1.4\n%%EOF\n"), "captions", "a.pdf")).status).toBe(415);
    expect((await upload(text(VTT), "file", "a.vtt")).status).toBe(415);
    expect((await upload(text(VTT), "video", "a.vtt")).status).toBe(415);
    expect(readdirSync(dir)).toEqual([]);
  });

  test("captions are limited to 1 MB", async () => {
    signIn(await createAdmin());
    const big = text(`${VTT}${"x".repeat(1024 * 1024)}`);
    const response = await upload(big, "captions", "big.vtt");
    expect(response.status).toBe(413);
    expect(readdirSync(dir)).toEqual([]);
  });

  test("an upload used as a lesson's captions can't be deleted", async () => {
    signIn(await createAdmin());
    const saved = await (await upload(text(VTT), "captions", "Welcome.vtt")).json();
    await createCourse({
      title: "Captions course",
      lessons: [{ title: "Welcome", captionsUrl: saved.url }],
    });
    const refused = await deleteUpload(request("/x"), routeParams({ uploadId: saved.id }));
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toContain(
      'Lesson "Welcome" captions in "Captions course"',
    );
  });
});

describe("a video lesson's captions and transcript", () => {
  async function patch(lessonId: string, body: unknown) {
    return patchLesson(
      jsonRequest(`/api/admin/lessons/${lessonId}`, body, "PATCH"),
      routeParams({ lessonId }),
    );
  }

  test("saved by PATCH; captions must be a path on this site", async () => {
    const course = await createCourse();
    const lessonId = course.lessons[0].id;

    signIn(await createUser());
    expect((await patch(lessonId, { captionsUrl: "/uploads/a.vtt" })).status).toBe(403);

    signIn(await createAdmin());
    const saved = await patch(lessonId, {
      captionsUrl: " /uploads/0123456789abcdef0123456789abcdef.vtt ",
      transcript: "  # Welcome\n\nHello, officers.  ",
    });
    expect(saved.status).toBe(200);
    const row = await prisma.lesson.findUniqueOrThrow({ where: { id: lessonId } });
    expect(row.captionsUrl).toBe("/uploads/0123456789abcdef0123456789abcdef.vtt");
    expect(row.transcript).toBe("# Welcome\n\nHello, officers.");

    for (const captionsUrl of [
      "javascript:alert(1)",
      "https://evil.example/captions.vtt",
      "//evil.example/captions.vtt",
      "/\\evil.example",
      "captions.vtt",
    ]) {
      const refused = await patch(lessonId, { captionsUrl });
      expect(refused.status).toBe(400);
      expect((await refused.json()).error).toContain("Captions must be a WebVTT file on this site");
    }
    const tooLong = await patch(lessonId, { transcript: "x".repeat(100_001) });
    expect(tooLong.status).toBe(400);

    // Blank clears them.
    expect((await patch(lessonId, { captionsUrl: "", transcript: "  " })).status).toBe(200);
    const cleared = await prisma.lesson.findUniqueOrThrow({ where: { id: lessonId } });
    expect(cleared.captionsUrl).toBeNull();
    expect(cleared.transcript).toBeNull();
  });

  test("saved when a lesson is created: captions for this site's player only", async () => {
    const course = await createCourse();
    const module = await prisma.module.findFirstOrThrow({ where: { courseId: course.id } });
    signIn(await createAdmin());
    const create = (body: Record<string, unknown>) =>
      createLesson(
        jsonRequest(`/api/admin/modules/${module.id}/lessons`, { title: "New", ...body }),
        routeParams({ moduleId: module.id }),
      );

    const local = await create({
      mediaType: "LOCAL",
      videoUrl: "/videos/a.mp4",
      captionsUrl: "/uploads/0123456789abcdef0123456789abcdef.vtt",
      transcript: "Hello.",
    });
    expect(local.status).toBe(201);
    expect(await local.json()).toMatchObject({
      captionsUrl: "/uploads/0123456789abcdef0123456789abcdef.vtt",
      transcript: "Hello.",
    });

    // Vimeo and YouTube show their own captions; the transcript still applies.
    const vimeo = await create({
      mediaType: "VIMEO",
      vimeoId: "76979871",
      captionsUrl: "/uploads/0123456789abcdef0123456789abcdef.vtt",
      transcript: "Hello.",
    });
    expect(await vimeo.json()).toMatchObject({ captionsUrl: null, transcript: "Hello." });

    // A reading has neither.
    const reading = await create({ type: "READING", body: "Text.", transcript: "Hello." });
    expect(await reading.json()).toMatchObject({ captionsUrl: null, transcript: null });

    const refused = await create({
      mediaType: "LOCAL",
      videoUrl: "/videos/a.mp4",
      captionsUrl: "https://evil.example/a.vtt",
    });
    expect(refused.status).toBe(400);
  });
});
