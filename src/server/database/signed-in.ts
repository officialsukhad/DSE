import "server-only";
import type { Transaction } from "kysely";
import type { FieldError } from "../../contracts/api";
import type { ErrorCode } from "../../contracts/errors";
import { ApiError } from "../http/api-error";
import { requireProof, type Session } from "../identity/session";
import { asPerson } from "./access";
import type { PersonTables } from "./tables";

/** How the functions in supabase/migrations refuse. */
const refusals: Record<string, ErrorCode> = {
  DS403: "ACTION_FORBIDDEN",
  DS404: "NOT_FOUND",
  DS409: "CONFLICT",
  DS502: "PROVIDER_UNAVAILABLE",
  DS503: "FEATURE_UNAVAILABLE",
};

/**
 * Runs work as this person, in one transaction. The database decides again what they may see and do,
 * and its refusals become the agreed errors. Nothing of a refused request stays.
 */
export async function asSignedIn<Result>(
  session: Session,
  work: (transaction: Transaction<PersonTables>) => Promise<Result>,
): Promise<Result> {
  try {
    return await asPerson(session.personId, work);
  } catch (error) {
    const { code, detail } = (error ?? {}) as { code?: unknown; detail?: unknown };
    if (typeof code !== "string") throw error;
    if (code === "DS401") requireProof(session);
    if (code === "DS422") throw new ApiError("VALIDATION_FAILED", { fields: JSON.parse(String(detail)) as FieldError[] });
    if (code === "DS429") throw new ApiError("RATE_LIMITED", { retryAfterSeconds: Number(detail), cause: error });
    if (refusals[code]) throw new ApiError(refusals[code], { cause: error });
    throw error;
  }
}
