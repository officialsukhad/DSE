import "server-only";
import { randomUUID } from "node:crypto";
import { trace } from "@opentelemetry/api";
import { errorResponseSchema } from "../../contracts/api";
import { errorDefinitions, isRetryable } from "../../contracts/errors";
import { log } from "../log";
import { ApiError } from "./api-error";

/**
 * Wraps every `/api/v1` handler. It adds the request ID, writes one log line per request,
 * and turns anything thrown into the agreed error response with no internal detail.
 */
export function apiRoute(route: string, handle: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    const requestId = `req_${randomUUID()}`;
    const started = performance.now();
    trace.getActiveSpan()?.setAttribute("app.request_id", requestId);
    let response: Response;
    let failure: ApiError | undefined;
    try {
      response = await handle(request);
    } catch (error) {
      failure = error instanceof ApiError ? error : new ApiError("INTERNAL", { cause: error });
      response = toResponse(failure, requestId);
    }
    // Some replies, such as redirects, have headers that cannot be changed. The copy's can.
    response = new Response(response.body, response);
    response.headers.set("X-Request-Id", requestId);
    // Private unless the handler says otherwise.
    if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "private, no-store");

    const { status } = response;
    const durationMs = Math.round(performance.now() - started);
    const fields = { requestId, route, status, durationMs, errorCode: failure?.code };
    // An expected refusal, such as a missing record, needs no stack.
    if (status >= 500) log("error", "request.failed", fields, failure);
    else log("info", "request.finished", fields);
    return response;
  };
}

function toResponse({ code, fields, retryAfterSeconds }: ApiError, requestId: string): Response {
  const body = errorResponseSchema.parse({
    error: { code, requestId, retryable: isRetryable(code), retryAfterSeconds, fields },
  });
  const headers = retryAfterSeconds === null ? undefined : { "Retry-After": String(retryAfterSeconds) };
  return Response.json(body, { status: errorDefinitions[code].status, headers });
}
