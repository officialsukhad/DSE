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
};

const timeoutMilliseconds = 20_000;

/** Sends one request to our own server. It never throws. */
export async function callApi<T = undefined>({ method, path, body, idempotencyKey, reply }: Call<T>): Promise<Result<T>> {
  let response: Response;
  let received: unknown;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      cache: "no-store",
      headers: {
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(idempotencyKey && { [idempotencyHeader]: idempotencyKey }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMilliseconds),
    });
    const text = await response.text();
    received = parseJson(text);
  } catch {
    return { ok: false, failure: { code: navigator.onLine ? "LOST" : "OFFLINE" } };
  }
  if (!response.ok) return { ok: false, failure: readErrorResponse(received) };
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
