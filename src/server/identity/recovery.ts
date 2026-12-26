import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { confirmRecoveryRequestSchema, recoveryRequestSchema } from "../../contracts/auth";
import type { CodeChallenge } from "../../contracts/identity";
import type { Locale } from "../../i18n/locales";
import { signInDatabase } from "../database/access";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { clearAttempts, limitUses } from "../limits/attempts";
import { emailsSent, passwordAttemptsOfOwner } from "../limits/limits";
import { sendMessage } from "../messages/messages";
import { consumeCode, createCode, endCodes, findRepeat, fingerprint, isUuid, requestKey, toChallenge } from "./codes";
import { tellOwner } from "./owner";
import { hashPassword, isTooCommon } from "./passwords";
import { isRecoveryOpen } from "./terms";

/** Everything here happens the same way for an email with no account. The difference is a message that is never sent. */
export async function startRecovery(
  { email: typed, language }: z.infer<typeof recoveryRequestSchema>,
  idempotencyKey: string,
  network: string,
): Promise<CodeChallenge> {
  if (!isRecoveryOpen()) throw new ApiError("FEATURE_UNAVAILABLE");
  const email = typed.toLowerCase();
  const request = { key: requestKey("recovery", null, idempotencyKey), fingerprint: fingerprint(email, language) };
  const database = signInDatabase();
  const earlier = await findRepeat(database, request);
  if (earlier) return toChallenge(earlier, typed);
  const save = () =>
    database.transaction().execute(async (transaction) => {
      // There may be no account to lock, so two requests for one email wait for each other here instead.
      await sql`select pg_advisory_xact_lock(hashtextextended(${`recovery:${email}`}, 0))`.execute(transaction);
      const repeat = await findRepeat(transaction, request);
      if (repeat) return { repeat };
      return { code: await createCode(transaction, { purpose: "recovery", email }, email, request) };
    });
  const { repeat, code } = await limitUses(emailsSent(email, network), save, ({ repeat }) => !repeat);
  if (repeat) return toChallenge(repeat, typed);
  afterReply("recovery.messageFailed", () => sendRecoveryCode(email, language, code.code));
  return toChallenge(code, typed);
}

/** Runs after the reply, because it takes longer for an email that has an account. */
async function sendRecoveryCode(email: string, language: Locale, code: string): Promise<void> {
  const owner = await signInDatabase()
    .selectFrom("identity.users")
    .select("id")
    .where("email", "=", email)
    .executeTakeFirst();
  if (owner) await sendMessage({ channel: "email", to: email, language, kind: "recoveryCode", code });
}

/** Sets the new password and signs the account out everywhere. Staff still need their second step to sign in. */
export async function confirmRecovery(
  { challengeId, code: typed, newPassword }: z.infer<typeof confirmRecoveryRequestSchema>,
  network: string,
): Promise<void> {
  const database = signInDatabase();
  const waiting = isUuid(challengeId)
    ? await database
        .selectFrom("identity.codes")
        .select("destination")
        .where("id", "=", challengeId)
        .where("purpose", "=", "recovery")
        .where("endedAt", "is", null)
        .executeTakeFirst()
    : undefined;
  if (!waiting) throw new ApiError("CODE_INVALID");
  // Before the code, so that choosing a better password does not need a new one.
  const email = waiting.destination;
  if (await isTooCommon(newPassword, email)) {
    throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "newPassword", code: "TOO_COMMON" }] });
  }
  const password = await hashPassword(newPassword);

  const userId = await database.transaction().execute(async (transaction) => {
    const code = await consumeCode(transaction, challengeId, typed, { purpose: "recovery" });
    if (!code) return null;
    const user = await transaction
      .updateTable("identity.users")
      // The code reached this address, so it is verified too.
      .set({ emailVerified: true })
      .where("email", "=", code.destination)
      .returning("id")
      .executeTakeFirst();
    if (!user) return null;
    // An invited or imported person has no password yet.
    await transaction
      .insertInto("identity.credentials")
      .values({ userId: user.id, accountId: user.id, password })
      .onConflict((conflict) => conflict.column("userId").doUpdateSet({ password, updatedAt: new Date() }))
      .execute();
    await transaction.deleteFrom("identity.sessions").where("userId", "=", user.id).execute();
    await endCodes(transaction, user.id, email);
    return user.id;
  });
  if (!userId) throw new ApiError("CODE_INVALID");
  // Someone else's wrong guesses must not keep the owner out now.
  await clearAttempts(passwordAttemptsOfOwner(email, network));
  tellOwner(userId, "passwordChanged");
}
