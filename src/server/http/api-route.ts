import "server-only";
import { randomUUID } from "node:crypto";
import { trace } from "@opentelemetry/api";
import { errorResponseSchema } from "../../contracts/api";
import { errorDefinitions, isRetryable } from "../../contracts/errors";
import { isDatabaseDown } from "../database/access";
import { readEnv } from "../env";
import { log } from "../log";
import { countRequest } from "../monitoring/figures";
import { ApiError } from "./api-error";
import { refuseWhileReadOnly } from "./read-only";
import { withRequestId } from "./request-id";

interface Options {
  /**
   * Only for a company's server, which sends no `Origin`. The handler must check a signature before anything else.
   */
  readonly isSigned?: boolean;
}

/**
 * Wraps every `/api/v1` handler. It adds the request ID, writes one log line per request,
 * and turns anything thrown into the agreed error response with no internal detail.
 * It refuses a write from any page but our own, and while the site is only to read, unless the route is for signed messages.
 */
export function apiRoute(route: string, handle: (request: Request) => Promise<Response>, { isSigned = false }: Options = {}) {
  return async (request: Request): Promise<Response> => {
    const requestId = `req_${randomUUID()}`;
    const started = performance.now();
    trace.getActiveSpan()?.setAttribute("app.request_id", requestId);
    let response: Response;
    let failure: ApiError | undefined;
    try {
      if (!isSigned) {
        refuseOtherSites(request);
        await refuseWhileReadOnly(route);
      }
      response = await withRequestId(requestId, () => handle(request));
    } catch (error) {
      failure = toApiError(error);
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
    countRequest(route, durationMs, failure?.code);
    return response;
  };
}

/** Browsers add `Origin` to every write and pages cannot change it. A request without one did not come from our pages. */
function refuseOtherSites({ method, headers }: Request): void {
  if (method === "GET" || method === "HEAD") return;
  if (headers.get("Origin") !== readEnv(process.env).APP_ORIGIN) throw new ApiError("ACTION_FORBIDDEN");
}

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError(isDatabaseDown(error) ? "PROVIDER_UNAVAILABLE" : "INTERNAL", { cause: error });
}

function toResponse({ code, fields, retryAfterSeconds }: ApiError, requestId: string): Response {
  const body = errorResponseSchema.parse({
    error: { code, requestId, retryable: isRetryable(code), retryAfterSeconds, fields },
  });
  const headers = retryAfterSeconds === null ? undefined : { "Retry-After": String(retryAfterSeconds) };
  return Response.json(body, { status: errorDefinitions[code].status, headers });
}
