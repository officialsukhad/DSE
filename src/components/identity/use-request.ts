import { useRef, useState, useSyncExternalStore } from "react";
import type { z } from "zod";
import { callApi, type Failure, type Result } from "./api-client";
import { viewerResource } from "./resource";

type Write<T> = {
  method: "POST" | "PUT" | "DELETE";
  path: `/${string}`;
  body?: unknown;
  reply?: z.ZodType<T>;
  /** For a request that sends a message or creates something. Trying again then sends the same key. */
  isKeyed?: boolean;
};

/** The step was done in another tab, or the session ended. */
const stepMayHaveMoved = ["UNAUTHENTICATED", "PROFILE_INCOMPLETE", "SECOND_STEP_REQUIRED", "CONFLICT"];
/** The request may have worked although the reply says otherwise or never came. */
export const mayHaveWorked = ({ code }: Failure) => ["LOST", "INTERNAL", "TIMEOUT"].includes(code);

export type WriteRequest = ReturnType<typeof useRequest>;

/** One write at a time, with its failure and the wait before the next try. */
export function useRequest() {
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
    const result = await callApi({ ...call, ...(isKeyed && { idempotencyKey: unfinished.current.key }) });

    if (result.ok) unfinished.current = null;
    else {
      const { failure } = result;
      if (stepMayHaveMoved.includes(failure.code) || mayHaveWorked(failure)) await viewerResource.load();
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
