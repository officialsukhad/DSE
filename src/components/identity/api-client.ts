import type { z } from "zod";
import { idempotencyHeader, readErrorResponse, type ReceivedError } from "../../contracts/api";

/** `OFFLINE` and `LOST` never come from the server. After `LOST`, nobody knows whether the request arrived. */
export type Failure = ReceivedError | { code: "OFFLINE" | "LOST" };

export type Result<T> = { ok: true; data: T } | { ok: false; failure: Failure };

type Call<T> = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** The address after `/api/v1`. */
  path: `/${string}`;
  body?: unknown;
  idempotencyKey?: string;
  /** Leave out for a reply with no body. */
  reply?: z.ZodType<T>;
  /** The reply is a file. It comes back as text. */
  isText?: boolean;
  /** Stops waiting, such as when a newer search replaces this one. The result is then of no use. */
  signal?: AbortSignal;
  /** Lets the browser finish sending it after the tab is closed. For small bodies only. */
  outlivesPage?: boolean;
  /** For the few requests that the server itself may take longer over. */
  timeoutSeconds?: number;
};

const usualTimeoutSeconds = 20;

/** Sends one request to our own server. It never throws. */
export async function callApi<T = undefined>({ method, path, body, idempotencyKey, reply, isText = false, signal, outlivesPage = false, timeoutSeconds = usualTimeoutSeconds }: Call<T>): Promise<Result<T>> {
  // `AbortSignal.any` would join the two, but Safari before 17.4 does not have it.
  const stop = new AbortController();
  const abort = () => stop.abort();
  const timer = setTimeout(abort, timeoutSeconds * 1000);
  signal?.addEventListener("abort", abort);
  if (signal?.aborted) abort();
  let response: Response;
  let received: unknown;
  let text: string;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      cache: "no-store",
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(idempotencyKey && { [idempotencyHeader]: idempotencyKey }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: stop.signal,
      ...(outlivesPage && { keepalive: true }),
    });
    text = await response.text();
    received = parseJson(text);
  } catch {
    return { ok: false, failure: { code: navigator.onLine ? "LOST" : "OFFLINE" } };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
  if (!response.ok) return { ok: false, failure: readErrorResponse(received) };
  if (isText) return { ok: true, data: text as T };
  if (!reply) return { ok: true, data: undefined as T };
  const parsed = reply.safeParse(received);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, failure: readErrorResponse(null) };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
