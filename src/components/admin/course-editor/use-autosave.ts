"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { SendResult } from "./api";

export type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "error"; message: string };

/**
 * The save status of one editor section (course settings, a module, a lesson). Every change in
 * the editor saves itself; this queues a section's saves so they reach the server in order, and
 * remembers which fields failed so a later success elsewhere doesn't hide the failure.
 *
 * While a save is running or has failed, leaving the page asks for confirmation.
 */
export function useAutosave() {
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const pendingRef = useRef(0);
  const errorsRef = useRef(new Map<string, string>());
  const [state, setState] = useState<SaveState>({ kind: "idle" });

  const settle = useCallback(() => {
    if (pendingRef.current > 0) return setState({ kind: "saving" });
    const [firstError] = errorsRef.current.values();
    setState(firstError ? { kind: "error", message: firstError } : { kind: "saved" });
  }, []);

  /** Runs `task` after this section's earlier saves; `key` names the field(s) it saves. */
  const run = useCallback(
    <T>(key: string, task: () => Promise<SendResult<T>>): Promise<SendResult<T>> => {
      pendingRef.current += 1;
      setState({ kind: "saving" });
      const result = queueRef.current.then(task, task);
      queueRef.current = result.catch(() => undefined);
      return result.then((outcome) => {
        pendingRef.current -= 1;
        if (outcome.ok) errorsRef.current.delete(key);
        else errorsRef.current.set(key, outcome.error);
        settle();
        return outcome;
      });
    },
    [settle],
  );

  /** Marks a field as not saved without asking the server (the value can't be sent as it is). */
  const fail = useCallback(
    (key: string, message: string) => {
      errorsRef.current.set(key, message);
      settle();
    },
    [settle],
  );

  /** Forgets a field's failure, e.g. when its change was undone. */
  const clear = useCallback(
    (key: string) => {
      if (errorsRef.current.delete(key)) settle();
    },
    [settle],
  );

  const unsaved = state.kind === "saving" || state.kind === "error";
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return { state, run, fail, clear };
}
