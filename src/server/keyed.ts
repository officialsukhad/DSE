import "server-only";
import { createHmac } from "node:crypto";
import { readEnv } from "./env";
import { ApiError } from "./http/api-error";

/** Hides a value so that only this server can recognise it. The first part says what it is for. */
export function keyed(...parts: readonly string[]): string {
  const { AUTH_SECRET } = readEnv(process.env);
  if (!AUTH_SECRET) throw new ApiError("PROVIDER_UNAVAILABLE");
  return createHmac("sha256", AUTH_SECRET).update(JSON.stringify(parts)).digest("hex");
}
