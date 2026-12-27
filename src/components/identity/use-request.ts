import { useRef, useState, useSyncExternalStore } from "react";
import type { z } from "zod";
import { callApi, type Failure, type Result } from "./api-client";
import { useIsOnTop } from "./drafts";
import { viewerResource } from "./resource";
import { sameSessionReturned, sessionHasEnded } from "./session-return";

type Write<T> = {
  method: "POST" | "PUT" | "DELETE";
  path: `/${string}`;
  body?: unknown;
  reply?: z.ZodType<T>;
  /** For a request that sends a message or creates something. Trying again then sends the same key. */
  isKeyed?: boolean;
  timeoutSeconds?: number;
  isText?: boolean;
};

/** The step was done in another tab, the session ended, or someone's access was changed. */
const viewerMayHaveChanged = [
  "UNAUTHENTICATED",
  "PROFILE_INCOMPLETE",
  "SECOND_STEP_REQUIRED",
  "CONFLICT",
  "FORBIDDEN",
  "ACTION_FORBIDDEN",
];
/** The request may have worked although the reply says otherwise or never came. */
export const mayHaveWorked = ({ code }: Failure) => ["LOST", "INTERNAL", "TIMEOUT"].includes(code);

export type WriteRequest = ReturnType<typeof useRequest>;

/**
 * One write at a time, with its failure and the wait before the next try.
 * If the session ended, it waits until the same person has signed in again on top of the page, then sends the same write.
 */
export function useRequest() {
  const isOnTop = useIsOnTop();
  const [isPending, setIsPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  const isBusy = useRef(false);
  const unfinished = useRef<{ request: string; key: string } | null>(null);
  const waitSeconds = useSecondsUntil(retryAt);

  /** Null when another request is still running or the wait is not over. */
  async function send<T = undefined>({ isKeyed, ...call }: Write<T>): Promise<Result<T> | null> {
    if (isBusy.current || Date.now() < retryAt) return null;
    isBusy.current = true;
    setIsPending(true);
    setFailure(null);

    const request = JSON.stringify([call.path, call.body]);
    if (unfinished.current?.request !== request) unfinished.current = { request, key: crypto.randomUUID() };
    const { key } = unfinished.current;
    let result: Result<T>;
    let mustRepeat: boolean;
    do {
      result = await callApi({ ...call, ...(isKeyed && { idempotencyKey: key }) });
      if (!result.ok && (viewerMayHaveChanged.includes(result.failure.code) || mayHaveWorked(result.failure))) {
        await viewerResource.load();
      }
      mustRepeat = !result.ok && !isOnTop && sessionHasEnded(result.failure) && (await sameSessionReturned());
    } while (mustRepeat);

    if (result.ok) unfinished.current = null;
    else {
      const { failure } = result;
      if (failure.code === "RATE_LIMITED" && failure.retryAfterSeconds !== null) {
        setRetryAt(Date.now() + failure.retryAfterSeconds * 1000);
      }
      setFailure(failure);
    }
    isBusy.current = false;
    setIsPending(false);
    return result;
  }

  return { send, isPending, failure, setFailure, waitSeconds };
}

function everySecond(tick: () => void) {
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
}

/** Whole seconds left until a moment, counted down. Zero once it has passed. */
export function useSecondsUntil(moment: number): number {
  return useSyncExternalStore(
    everySecond,
    () => Math.max(0, Math.ceil((moment - Date.now()) / 1000)),
    () => 0,
  );
}
