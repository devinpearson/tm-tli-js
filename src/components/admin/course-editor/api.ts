/** The outcome of an editor request: the server's answer, or a reason an admin can act on. */
export type SendResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Sends JSON to an admin API and reads its `{ error }` message when it refuses. */
export async function sendJson<T = Record<string, unknown>>(
  url: string,
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  body?: unknown,
): Promise<SendResult<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: "The server couldn't be reached. Check your connection." };
  }

  const data = await response.json().catch(() => ({}));
  if (response.ok) return { ok: true, data: data as T };
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      error: "You've been signed out, or are no longer an admin. Sign in again.",
    };
  }
  const message = typeof data?.error === "string" ? data.error : `Error ${response.status}.`;
  return { ok: false, error: message };
}
