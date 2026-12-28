import "server-only";
import { trace } from "@opentelemetry/api";
import type { ErrorCode } from "../contracts/errors";

/**
 * Everything a log line may contain. Before adding a field, check that it can never hold
 * a name, contact detail, credential, learner's work or payment detail.
 */
export interface LogFields {
  readonly requestId?: string;
  /** The pattern, such as `GET /api/v1/courses/[courseSlug]`, never the address that was asked for. */
  readonly route?: string;
  readonly status?: number;
  readonly durationMs?: number;
  readonly errorCode?: ErrorCode;
  /** One of our own fixed words, such as `missingColumn`. */
  readonly reason?: string;
}

const fieldNames = ["requestId", "route", "status", "durationMs", "errorCode", "reason"] as const satisfies (keyof LogFields)[];

/** Writes one line of JSON. Fields that `LogFields` does not list are dropped, whatever the caller passed. */
export function log(
  level: "info" | "warn" | "error",
  event: `${string}.${string}`,
  fields: LogFields = {},
  error?: unknown,
): void {
  const line = {
    time: new Date().toISOString(),
    level,
    event,
    environment: process.env.APP_ENV,
    release: process.env.RELEASE_SHA || undefined,
    traceId: trace.getActiveSpan()?.spanContext().traceId,
    ...Object.fromEntries(fieldNames.map((name) => [name, fields[name]])),
    error: error === undefined ? undefined : describeError(error),
  };
  console[level](JSON.stringify(line));
}

interface ErrorDescription {
  readonly name: string;
  readonly code?: string;
  readonly stack?: string[];
  readonly cause?: ErrorDescription;
}

/** What failed and where. It leaves out the message, because databases and providers put people's data in it. */
export function describeError(error: unknown, depth = 0): ErrorDescription {
  if (!(error instanceof Error)) return { name: "NotAnError" };
  const { code } = error as { code?: unknown };
  return {
    name: /^\w{1,60}$/.test(error.name) ? error.name : "Error",
    code: typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? code : undefined,
    stack: stackWithoutMessage(error),
    cause: error.cause === undefined || depth === 3 ? undefined : describeError(error.cause, depth + 1),
  };
}

function stackWithoutMessage({ message, stack = "" }: Error): string[] | undefined {
  const start = stack.indexOf(message);
  // The message changed later, so the old one may still be in there.
  if (start === -1 || (message === "" && /^.*:/.test(stack))) return undefined;
  const frames = stack.slice(start + message.length).split("\n").slice(1, 9);
  return frames.map((frame) => frame.trim());
}
