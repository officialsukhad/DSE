import "server-only";
import type { z } from "zod";
import { idempotencyHeader, idempotencyKeySchema, type FieldError } from "../../contracts/api";
import { ApiError } from "./api-error";

const usualBytes = 16 * 1024;

interface Options {
  /** Only for a request whose contract allows a larger body. */
  readonly maximumBytes?: number;
}

/** Reads a JSON body and checks it against its contract. Throws the agreed error for anything else. */
export async function readBody<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
  { maximumBytes = usualBytes }: Options = {},
): Promise<z.infer<Schema>> {
  let body: unknown;
  try {
    // Another site can send a form without asking the browser first, but not JSON.
    if (!/^application\/json\b/i.test(request.headers.get("Content-Type") ?? "")) throw new SyntaxError();
    body = JSON.parse((await readRaw(request, maximumBytes)).toString("utf8"));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "body", code: "INVALID_FORMAT" }] });
  }
  const result = schema.safeParse(body);
  if (result.success) return savable(result.data);
  throw new ApiError("VALIDATION_FAILED", { fields: result.error.issues.map((issue) => toFieldError(issue, body)) });
}

/** Reads the query of a list. */
export function readQuery<Schema extends z.ZodType>(request: Request, schema: Schema): z.infer<Schema> {
  const result = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (result.success) return savable(result.data);
  const paths = new Set(result.error.issues.map((issue) => issue.path.join(".")));
  throw new ApiError("VALIDATION_FAILED", { fields: [...paths].map((path) => ({ path, code: "INVALID_FORMAT" })) });
}

/** The key that lets a person try again without anything happening twice. */
export function readIdempotencyKey(request: Request): string {
  const result = idempotencyKeySchema.safeParse(request.headers.get(idempotencyHeader));
  if (result.success) return result.data.toLowerCase();
  throw new ApiError("VALIDATION_FAILED", { fields: [{ path: idempotencyHeader, code: "REQUIRED" }] });
}

/** The exact bytes that arrived, for checking a signature. Everything else uses `readBody`. */
export async function readRaw(request: Request, maximumBytes: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  // Counts what arrives, because the length a sender claims can be wrong.
  for await (const chunk of request.body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > maximumBytes) throw new ApiError("PAYLOAD_TOO_LARGE");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Postgres cannot keep the character with the number 0, nor half an emoji. Both would be an error of the server, tried again for ever. */
function savable<Value>(value: Value): Value {
  const fields: FieldError[] = [];
  const look = (part: unknown, path: string): void => {
    if (typeof part === "string") {
      if (part.includes("\0") || !part.isWellFormed()) fields.push({ path: path || "body", code: "INVALID_FORMAT" });
    } else if (part !== null && typeof part === "object") {
      for (const [key, inner] of Object.entries(part)) {
        // A name inside a list of names, such as a setting, is somebody's text too. It is not repeated back.
        if (key.includes("\0") || !key.isWellFormed()) fields.push({ path: path || "body", code: "INVALID_FORMAT" });
        else look(inner, path ? `${path}.${key}` : key);
      }
    }
  };
  look(value, "");
  if (fields.length > 0) throw new ApiError("VALIDATION_FAILED", { fields });
  return value;
}

function toFieldError(issue: z.core.$ZodIssue, body: unknown): FieldError {
  // An unknown field's name comes from the sender, so it is not repeated back.
  const path = issue.path.join(".") || "body";
  const value = issue.path.reduce<unknown>((part, key) => (part as Record<PropertyKey, unknown> | null)?.[key], body);
  if (value === undefined || (typeof value === "string" && value.trim() === "")) return { path, code: "REQUIRED" };
  if (issue.code === "too_small" && issue.origin === "string") return { path, code: "TOO_SHORT", min: Number(issue.minimum) };
  if (issue.code === "too_big" && issue.origin === "string") return { path, code: "TOO_LONG", max: Number(issue.maximum) };
  return { path, code: "INVALID_FORMAT" };
}
