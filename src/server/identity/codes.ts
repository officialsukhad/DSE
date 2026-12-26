import "server-only";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { Kysely, Transaction } from "kysely";
import type { CodeChallenge } from "../../contracts/identity";
import type { PersonTables, SignInTables, CodePurpose } from "../database/tables";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";

type Tables = SignInTables & PersonTables;
export type SignInTransaction = Transaction<Tables>;

const minutes = 60 * 1000;
export const codeLifetime = 10 * minutes;
const resendWait = 1 * minutes;
const maximumTries = 5;
/** Long enough to recognise a repeated request. */
const keptAfterExpiry = 24 * 60 * minutes;

/** Who a code belongs to: a registration that is waiting, or a person who is signing in. */
export type CodeOwner =
  | { readonly purpose: "registration"; readonly registrationId: string }
  | { readonly purpose: Exclude<CodePurpose, "registration">; readonly userId: string };

/** The request that asked for a code. */
export interface CodeRequest {
  /** Its `Idempotency-Key`, with what it was for. */
  readonly key: string;
  /** Its body, through `fingerprint`. */
  readonly fingerprint: string;
}

/** Hides a value so that only this server can compare it. */
function keyed(...parts: readonly string[]): string {
  const { AUTH_SECRET } = readEnv(process.env);
  if (!AUTH_SECRET) throw new ApiError("PROVIDER_UNAVAILABLE");
  return createHmac("sha256", AUTH_SECRET).update(JSON.stringify(parts)).digest("hex");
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
  const isRegistration = owner.purpose === "registration";
  const ownerColumn = isRegistration ? "registrationId" : "userId";
  const ownerId = isRegistration ? owner.registrationId : owner.userId;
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
      registrationId: isRegistration ? ownerId : null,
      userId: isRegistration ? null : ownerId,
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

/**
 * Checks a typed code and ends it if it is right. Returns null for a wrong, used, replaced or expired one.
 * Commit the transaction either way, or a wrong try would not count.
 */
export async function consumeCode(
  transaction: SignInTransaction,
  challengeId: string,
  typed: string,
  owner: { readonly purpose: "registration" } | { readonly purpose: "email" | "phone"; readonly userId: string },
) {
  // Not a real identifier, so the database would refuse the question.
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(challengeId)) return null;
  // This also locks the row, so a second request with the same code waits, then finds it ended.
  const code = await transaction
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
  if (!isRight) return null;
  await transaction.updateTable("identity.codes").set({ endedAt: new Date() }).where("id", "=", code.id).execute();
  return code;
}
