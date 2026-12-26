import "server-only";
import type { FieldError } from "../../contracts/api";
import type { ErrorCode } from "../../contracts/errors";

interface Details {
  readonly fields?: FieldError[];
  readonly retryAfterSeconds?: number;
  /** Goes to the log without its message, never to the person. */
  readonly cause?: unknown;
}

/** Throw this inside `apiRoute` to send one of the agreed error codes. */
export class ApiError extends Error {
  override readonly name = "ApiError";
  readonly code: ErrorCode;
  readonly fields: FieldError[];
  readonly retryAfterSeconds: number | null;

  constructor(code: ErrorCode, { fields = [], retryAfterSeconds, cause }: Details = {}) {
    super(code, { cause });
    this.code = code;
    this.fields = fields;
    this.retryAfterSeconds = retryAfterSeconds ?? null;
  }
}
