import { describe, expect, test } from "bun:test";

import { GET } from "@/app/api/certificates/[code]/pdf/route";

import {
  createCompletion,
  createCourse,
  createUser,
  request,
  routeParams,
  signIn,
} from "./helpers";

function download(code: string) {
  return GET(request(`/api/certificates/${code}/pdf`), routeParams({ code }));
}

describe("GET /api/certificates/[code]/pdf", () => {
  test("gives the owner their certificate as a PDF", async () => {
    const owner = await createUser({ name: "Ada Learner" });
    const course = await createCourse({ title: "Officer Basics" });
    const { completion } = await createCompletion(owner, course, new Date("2026-03-01T09:00:00Z"));
    signIn(owner);

    const response = await download(completion.certificateCode);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toContain(completion.certificateCode);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });

  test("accepts the code typed loosely (lower case, no dashes)", async () => {
    const owner = await createUser();
    const course = await createCourse();
    const { completion } = await createCompletion(owner, course, new Date());
    signIn(owner);

    const loose = completion.certificateCode.toLowerCase().replaceAll("-", "");
    expect((await download(loose)).status).toBe(200);
  });

  test("answers 404 for someone else's certificate, an unknown code and a malformed one", async () => {
    const owner = await createUser();
    const other = await createUser();
    const course = await createCourse();
    const { completion } = await createCompletion(owner, course, new Date());
    signIn(other);

    expect((await download(completion.certificateCode)).status).toBe(404);
    expect((await download("TLI-ZZZZ-ZZZZ")).status).toBe(404);
    expect((await download("not-a-code")).status).toBe(404);
  });

  test("needs a session", async () => {
    const owner = await createUser();
    const course = await createCourse();
    const { completion } = await createCompletion(owner, course, new Date());

    expect((await download(completion.certificateCode)).status).toBe(401);
  });
});
