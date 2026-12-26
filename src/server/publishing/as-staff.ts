import "server-only";
import type { Transaction } from "kysely";
import type { z } from "zod";
import type { FieldError } from "../../contracts/api";
import type { ErrorCode } from "../../contracts/errors";
import { asPerson } from "../database/access";
import type { PersonTables } from "../database/tables";
import { ApiError } from "../http/api-error";
import { displayName } from "../identity/details";
import { requireProof, type Session } from "../identity/session";

export type PublishingTransaction = Transaction<PersonTables>;

/** How the functions in supabase/migrations refuse. */
const refusals: Record<string, ErrorCode> = {
  DS403: "ACTION_FORBIDDEN",
  DS404: "NOT_FOUND",
  DS409: "CONFLICT",
  DS503: "FEATURE_UNAVAILABLE",
};

/**
 * Runs publishing work as this person, in one transaction. The database decides again what they may see and do,
 * and its refusals become the agreed errors. Nothing of a refused request stays.
 */
export async function asStaff<Result>(
  session: Session,
  work: (transaction: PublishingTransaction) => Promise<Result>,
): Promise<Result> {
  try {
    return await asPerson(session.personId, work);
  } catch (error) {
    const { code, detail } = (error ?? {}) as { code?: unknown; detail?: unknown };
    if (typeof code !== "string") throw error;
    if (code === "DS401") requireProof(session);
    if (code === "DS422") throw new ApiError("VALIDATION_FAILED", { fields: JSON.parse(String(detail)) as FieldError[] });
    if (refusals[code]) throw new ApiError(refusals[code], { cause: error });
    throw error;
  }
}

/** What is missing before this content can be shown to visitors. */
export function missingFrom(schema: z.ZodType, content: unknown): FieldError[] {
  const paths = new Map<string, FieldError>();
  for (const { path: keys } of schema.safeParse(content).error?.issues ?? []) {
    const path = keys.join(".") || "content";
    const value = keys.reduce<unknown>((part, key) => (part as Record<PropertyKey, unknown> | null)?.[key], content);
    const isEmpty = value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
    paths.set(path, { path, code: isEmpty ? "REQUIRED" : "INVALID_FORMAT" });
  }
  return [...paths.values()];
}

/** Joins what the schema and the database each found, naming every field once. */
export function refuseMissing(...lists: readonly FieldError[][]): void {
  const fields = [...new Map(lists.flat().map((field) => [field.path, field])).values()];
  if (fields.length > 0) throw new ApiError("VALIDATION_FAILED", { fields });
}

/** A name as the database sends it. Null for an account that is gone. */
export type SavedName = { readonly first: string; readonly last: string | null; readonly order: "firstNameFirst" | "lastNameFirst" } | null;

export const nameOf = (name: SavedName): string | null =>
  name && displayName({ firstName: name.first, lastName: name.last }, name.order);

/** The parts of a status that courses and site content share. */
export interface StatusRow<Working extends string> {
  readonly id: string;
  readonly version: number;
  readonly archived: boolean;
  readonly updatedAt: Date;
  readonly workingNumber: number | null;
  readonly workingState: Working | null;
  readonly publishAt: Date | null;
  readonly liveNumber: number | null;
  readonly liveState: "published" | "withdrawn" | null;
  readonly liveSince: Date | null;
}

export const statusOf = <Working extends string>(row: StatusRow<Working>) => ({
  id: row.id,
  version: row.version,
  working:
    row.workingNumber === null
      ? null
      : { number: row.workingNumber, state: row.workingState!, publishAt: row.publishAt?.toISOString() ?? null },
  live: row.liveNumber === null ? null : { number: row.liveNumber, state: row.liveState!, since: row.liveSince!.toISOString() },
  archived: row.archived,
  updatedAt: row.updatedAt.toISOString(),
});
