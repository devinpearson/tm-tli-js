import type { UploadPurpose } from "@/lib/uploads";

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

export type UploadedFile = {
  id: string;
  storedName: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  /** The site path to store in a URL field: /uploads/<storedName>. */
  url: string;
};

/**
 * Uploads one file to /api/admin/uploads/file.upload with XMLHttpRequest, which (unlike fetch)
 * reports upload progress. The body is the file itself, streamed to disk by the server.
 */
export function uploadFile(
  file: File,
  purpose: UploadPurpose,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<SendResult<UploadedFile>> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/admin/uploads/file.upload?for=${purpose}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-Upload-Name", encodeURIComponent(file.name));
    xhr.responseType = "json";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0)
        options.onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      const data = xhr.response ?? {};
      if (xhr.status >= 200 && xhr.status < 300) return resolve({ ok: true, data });
      if (xhr.status === 401 || xhr.status === 403) {
        return resolve({
          ok: false,
          error: "You've been signed out, or are no longer an admin. Sign in again.",
        });
      }
      if (xhr.status === 413 && typeof data?.error !== "string") {
        return resolve({ ok: false, error: "That file is too large for the server to accept." });
      }
      resolve({
        ok: false,
        error: typeof data?.error === "string" ? data.error : `Error ${xhr.status}.`,
      });
    };
    xhr.onerror = () =>
      resolve({ ok: false, error: "The upload was interrupted. Check your connection and retry." });
    xhr.onabort = () => resolve({ ok: false, error: "Upload cancelled." });
    options.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}
