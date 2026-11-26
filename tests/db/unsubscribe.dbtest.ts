import { describe, expect, test } from "bun:test";

import { POST } from "@/app/unsubscribe/route";
import { createUnsubscribeToken } from "@/lib/unsubscribe";

import { createUser, prisma, request } from "./helpers";

async function reminders(userId: string) {
  return (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).emailReminders;
}

describe("POST /unsubscribe", () => {
  test("turns reminders off for the token in the URL (RFC 8058 one-click)", async () => {
    const user = await createUser();
    const other = await createUser();
    const token = createUnsubscribeToken(user.id);

    const response = await POST(
      request(`/unsubscribe?token=${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }),
    );

    expect(response.status).toBe(200);
    expect(await reminders(user.id)).toBe(false);
    expect(await reminders(other.id)).toBe(true);
  });

  test("takes the token from the form body", async () => {
    const user = await createUser();
    const body = new FormData();
    body.set("token", createUnsubscribeToken(user.id));

    const response = await POST(request("/unsubscribe", { method: "POST", body }));

    expect(response.status).toBe(200);
    expect(await reminders(user.id)).toBe(false);
  });

  test("changes nothing for a forged or missing token", async () => {
    const user = await createUser();
    const forged = `${user.id}.${"A".repeat(43)}`;

    const response = await POST(request(`/unsubscribe?token=${forged}`, { method: "POST" }));
    expect(response.status).toBe(400);
    expect((await POST(request("/unsubscribe", { method: "POST" }))).status).toBe(400);
    expect(await reminders(user.id)).toBe(true);
  });

  test("answers the same for an account that no longer exists", async () => {
    const token = createUnsubscribeToken("deleteduser123");
    const response = await POST(request(`/unsubscribe?token=${token}`, { method: "POST" }));
    expect(response.status).toBe(200);
  });
});
