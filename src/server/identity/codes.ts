import "server-only";
import { randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { Kysely, Transaction } from "kysely";
import type { CodeChallenge } from "../../contracts/identity";
import type { PersonTables, SignInTables, CodePurpose } from "../database/tables";
import { ApiError } from "../http/api-error";
import { keyed } from "../keyed";

type Tables = SignInTables & PersonTables;
export type SignInTransaction = Transaction<Tables>;

const minutes = 60 * 1000;
export const codeLifetime = 10 * minutes;
const resendWait = 1 * minutes;
const maximumTries = 5;
/** Long enough to recognise a repeated request. */
const keptAfterExpiry = 24 * 60 * minutes;

/** The purposes of codes that belong to a signed-in person. */
export type PersonalPurpose = Exclude<CodePurpose, "registration" | "recovery">;

/** Who a code belongs to: a waiting registration, a signed-in person, or an email that may have no account. */
export type CodeOwner =
  | { readonly purpose: "registration"; readonly registrationId: string }
  | { readonly purpose: "recovery"; readonly email: string }
  | { readonly purpose: PersonalPurpose; readonly userId: string };

function idOf(owner: CodeOwner) {
  if (owner.purpose === "registration") return { column: "registrationId", id: owner.registrationId } as const;
  if (owner.purpose === "recovery") return { column: "destination", id: owner.email } as const;
  return { column: "userId", id: owner.userId } as const;
}

/** The request that asked for a code. */
export interface CodeRequest {
  /** Its `Idempotency-Key`, with what it was for. */
  readonly key: string;
  /** Its body, through `fingerprint`. */
  readonly fingerprint: string;
}

export const fingerprint = (...parts: readonly string[]) => keyed("request", ...parts);

/** Keeps one kind of request from answering another's key. A signed-in person's keys are their own. */
export const requestKey = (kind: string, personId: string | null, key: string) => `${kind}:${personId ?? ""}:${key}`;

export interface NewCode {
  readonly id: string;
  /** For the message only. Never put it in a reply or a log. */
  readonly code: string;
  readonly expiresAt: Date;
  readonly createdAt: Date;
}

/**
 * Makes a code, and ends the owner's earlier ones. Lock the owner's row first, so that two requests cannot both do it.
 * Throws `RATE_LIMITED` if the last one was sent less than a minute ago.
 */
export async function createCode(
  transaction: SignInTransaction,
  owner: CodeOwner,
  destination: string,
  request: CodeRequest,
): Promise<NewCode> {
  const now = new Date();
  const { column: ownerColumn, id: ownerId } = idOf(owner);
  const last = await transaction
    .selectFrom("identity.codes")
    .select("createdAt")
    .where(ownerColumn, "=", ownerId)
    .where("purpose", "=", owner.purpose)
    .orderBy("createdAt", "desc")
    .limit(1)
    .executeTakeFirst();
  const wait = last ? last.createdAt.getTime() + resendWait - now.getTime() : 0;
  if (wait > 0) throw new ApiError("RATE_LIMITED", { retryAfterSeconds: Math.ceil(wait / 1000) });

  await transaction
    .updateTable("identity.codes")
    .set({ endedAt: now })
    .where(ownerColumn, "=", ownerId)
    .where("purpose", "=", owner.purpose)
    .where("endedAt", "is", null)
    .execute();
  await transaction
    .deleteFrom("identity.codes")
    .where("expiresAt", "<", new Date(now.getTime() - keptAfterExpiry))
    .execute();
  const id = randomUUID();
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const expiresAt = new Date(now.getTime() + codeLifetime);
  await transaction
    .insertInto("identity.codes")
    .values({
      id,
      purpose: owner.purpose,
      registrationId: ownerColumn === "registrationId" ? ownerId : null,
      userId: ownerColumn === "userId" ? ownerId : null,
      destination,
      codeHash: keyed("code", id, code),
      requestKey: request.key,
      requestFingerprint: request.fingerprint,
      createdAt: now,
      expiresAt,
    })
    .execute();
  return { id, code, createdAt: now, expiresAt };
}

/** Ends every open code that could still change this person's sign-in, such as after a new password. */
export async function endCodes(transaction: SignInTransaction, userId: string, email: string): Promise<void> {
  await transaction
    .updateTable("identity.codes")
    .set({ endedAt: new Date() })
    .where("endedAt", "is", null)
    .where((code) =>
      code.or([code("userId", "=", userId), code.and([code("purpose", "=", "recovery"), code("destination", "=", email)])]),
    )
    .execute();
}

/** The code an earlier copy of this request asked for. Throws `CONFLICT` if the key came with another body. */
export async function findRepeat(database: Kysely<Tables>, request: CodeRequest) {
  const code = await database
    .selectFrom("identity.codes")
    .select(["id", "registrationId", "destination", "createdAt", "expiresAt", "requestFingerprint"])
    .where("requestKey", "=", request.key)
    .executeTakeFirst();
  if (code && code.requestFingerprint !== request.fingerprint) throw new ApiError("CONFLICT");
  return code;
}

/** The database refuses to compare its identifiers with anything else. */
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

/** What the page needs to ask for the code. */
export function toChallenge(code: { id: string; createdAt: Date; expiresAt: Date }, destination: string): CodeChallenge {
  const secondsUntil = (time: number) => Math.max(0, Math.ceil((time - Date.now()) / 1000));
  return {
    challengeId: code.id,
    destination,
    expiresInSeconds: secondsUntil(code.expiresAt.getTime()),
    resendInSeconds: secondsUntil(code.createdAt.getTime() + resendWait),
  };
}

type ExpectedOwner =
  | { readonly purpose: "registration" | "recovery" }
  | { readonly purpose: PersonalPurpose; readonly userId: string };

/**
 * Counts a try and checks the typed code, without ending it. Returns null for a wrong, used, replaced or expired one.
 * For work that must come between the check and `endCode`. Anything else uses `consumeCode`.
 */
export async function checkCode(database: Kysely<Tables>, challengeId: string, typed: string, owner: ExpectedOwner) {
  if (!isUuid(challengeId)) return null;
  // In a transaction this also locks the row, so a second request with the same code waits, then finds it ended.
  const code = await database
    .updateTable("identity.codes")
    .set((column) => ({ tries: column("tries", "+", 1) }))
    .where("id", "=", challengeId)
    .where("purpose", "=", owner.purpose)
    .$if("userId" in owner, (query) => query.where("userId", "=", "userId" in owner ? owner.userId : ""))
    .where("endedAt", "is", null)
    .where("expiresAt", ">", new Date())
    .where("tries", "<", maximumTries)
    .returning(["id", "codeHash", "registrationId", "destination"])
    .executeTakeFirst();
  if (!code) return null;
  const isRight = timingSafeEqual(Buffer.from(code.codeHash, "hex"), Buffer.from(keyed("code", code.id, typed), "hex"));
  return isRight ? code : null;
}

/** Takes back the try that `checkCode` counted for a right code. */
export async function giveTryBack(database: Kysely<Tables>, id: string): Promise<void> {
  await database
    .updateTable("identity.codes")
    .set((column) => ({ tries: column("tries", "-", 1) }))
    .where("id", "=", id)
    .where("tries", ">", 0)
    .execute();
}

/** Uses up a code that `checkCode` accepted. False if another request did so first, or it expired. */
export async function endCode(transaction: SignInTransaction, id: string): Promise<boolean> {
  const now = new Date();
  const { numUpdatedRows } = await transaction
    .updateTable("identity.codes")
    .set({ endedAt: now })
    .where("id", "=", id)
    .where("endedAt", "is", null)
    .where("expiresAt", ">", now)
    .executeTakeFirst();
  return numUpdatedRows > 0n;
}

/**
 * Checks a typed code and ends it if it is right. Returns null for a wrong, used, replaced or expired one.
 * Commit the transaction either way, or a wrong try would not count.
 */
export async function consumeCode(transaction: SignInTransaction, challengeId: string, typed: string, owner: ExpectedOwner) {
  const code = await checkCode(transaction, challengeId, typed, owner);
  return code && (await endCode(transaction, code.id)) ? code : null;
}
