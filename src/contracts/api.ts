import { z } from "zod";
import { errorCodes, isRetryable, type ErrorCode } from "./errors";

/** Shown to people so that support can find the matching log entry. */
export const requestIdSchema = z.string().regex(/^req_[A-Za-z0-9_-]{6,64}$/);

const path = z.string().min(1);

/** The limits fill the placeholders in the wording, such as "Enter at least {min} characters". */
const fieldErrorSchema = z.discriminatedUnion("code", [
  z.strictObject({ path, code: z.enum(["REQUIRED", "INVALID_FORMAT", "ALREADY_USED", "TOO_COMMON"]) }),
  z.strictObject({ path, code: z.literal("TOO_SHORT"), min: z.number() }),
  z.strictObject({ path, code: z.literal("TOO_LONG"), max: z.number() }),
  z.strictObject({ path, code: z.literal("OUT_OF_RANGE"), min: z.number(), max: z.number() }),
]);

export type FieldError = z.infer<typeof fieldErrorSchema>;

/** The body of every failed `/api/v1` request. Extra properties are refused, so no internal detail can leak. */
export const errorResponseSchema = z.strictObject({
  error: z
    .strictObject({
      code: z.enum(errorCodes),
      requestId: requestIdSchema,
      retryable: z.boolean(),
      retryAfterSeconds: z.int().positive().nullable(),
      fields: z.array(fieldErrorSchema),
    })
    .refine((error) => error.retryable === isRetryable(error.code), {
      error: "does not match the code",
      path: ["retryable"],
    })
    .refine((error) => error.retryAfterSeconds === null || error.code === "RATE_LIMITED", {
      error: "is only for RATE_LIMITED",
      path: ["retryAfterSeconds"],
    })
    .refine((error) => error.fields.length === 0 || error.code === "VALIDATION_FAILED", {
      error: "are only for VALIDATION_FAILED",
      path: ["fields"],
    }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

/** What the web app shows. The request ID is missing when the reply did not come from our server. */
export type ReceivedError = Omit<ErrorResponse["error"], "requestId"> & { requestId: string | null };

/**
 * Reads the body of a failed request in the web app. It never throws.
 * A body it cannot read, or a code added after this page loaded, becomes `INTERNAL`.
 */
export function readErrorResponse(body: unknown): ReceivedError {
  const known = errorResponseSchema.safeParse(body);
  if (known.success) return known.data.error;
  const withId = z.object({ error: z.object({ requestId: requestIdSchema }) }).safeParse(body);
  const code: ErrorCode = "INTERNAL";
  return {
    code,
    requestId: withId.success ? withId.data.error.requestId : null,
    retryable: isRetryable(code),
    retryAfterSeconds: null,
    fields: [],
  };
}

/** Query of every list. Cursors are opaque: only the server reads them. */
export const pageQuerySchema = z.object({
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** Body of every list. An empty list is a success, never a 404. `nextCursor` is null on the last page. */
export function pageSchema<Item extends z.ZodType>(item: Item) {
  return z.strictObject({ items: z.array(item), nextCursor: z.string().min(1).nullable() });
}

/**
 * Sent with every write that can be repeated. Try again sends the same key.
 * The same key with a different body is a `CONFLICT`.
 */
export const idempotencyHeader = "Idempotency-Key";
export const idempotencyKeySchema = z.uuid();
