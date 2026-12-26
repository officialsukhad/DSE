import "server-only";
import type { z } from "zod";
import type { confirmSecondStepSetupResponseSchema, secondStepSetupResponseSchema } from "../../contracts/account";
import { signInDatabase } from "../database/access";
import { ApiError } from "../http/api-error";
import { limitGuesses } from "../limits/attempts";
import { secondStepAttempts } from "../limits/limits";
import { decryptKey, encryptKey, hashBackupCode, newBackupCodes, newKey, timeSlotOf } from "./authenticator";
import { recordChange } from "./audit";
import { consumeCode, type SignInTransaction } from "./codes";
import { partlyHidden } from "./details";
import { tellOwner } from "./owner";
import { newToken, requireProof, requireSession, requireStep, withNewToken, type Session } from "./session";

/** Long enough to install an app. */
const setupTime = 30 * 60 * 1000;

/** Each account's second step is checked by one request at a time, so that no code works twice. */
const lockSecondStep = (transaction: SignInTransaction, userId: string) =>
  transaction.selectFrom("identity.secondSteps").selectAll().where("userId", "=", userId).forUpdate().executeTakeFirst();

/** Accepts an authenticator or backup code, at sign-in or before a sensitive change. */
export async function enterSecondStep(request: Request, typed: string): Promise<Session> {
  const session = await requireSession(request);
  if (session.viewer.nextStep !== null) await requireStep(request, "secondStep");
  const { personId } = session;
  const token = newToken();
  const guess = async () => {
    const used = await signInDatabase()
      .transaction()
      .execute(async (transaction) => {
        const kind = await useCode(transaction, personId, typed);
        if (kind) await markConfirmed(transaction, session, token);
        return kind;
      });
    if (!used) throw new ApiError("CODE_INVALID");
    return used;
  };
  const used = await limitGuesses(secondStepAttempts(personId), guess, () => tellOwner(personId, "secondStepRefused"));
  if (used === "backup") tellOwner(personId, "backupCodeUsed");
  return withNewToken(token.token);
}

async function useCode(transaction: SignInTransaction, userId: string, typed: string): Promise<"app" | "backup" | null> {
  const secondStep = await lockSecondStep(transaction, userId);
  if (!secondStep?.encryptedKey) return null;
  if (/^\d{6}$/.test(typed)) {
    const slot = timeSlotOf(typed, decryptKey(secondStep.encryptedKey, userId));
    if (slot === null || slot <= Number(secondStep.lastTimeSlot)) return null;
    await transaction.updateTable("identity.secondSteps").set({ lastTimeSlot: slot }).where("userId", "=", userId).execute();
    return "app";
  }
  const { numUpdatedRows } = await transaction
    .updateTable("identity.backupCodes")
    .set({ usedAt: new Date() })
    .where("userId", "=", userId)
    .where("codeHash", "=", hashBackupCode(typed, userId))
    .where("usedAt", "is", null)
    .executeTakeFirst();
  return numUpdatedRows > 0n ? "backup" : null;
}

/** The session can now do more, so it gets a new token. */
async function markConfirmed(transaction: SignInTransaction, { id }: Session, token: ReturnType<typeof newToken>) {
  const { numUpdatedRows } = await transaction
    .updateTable("identity.sessions")
    .set({ ...token, secondStepConfirmedAt: new Date() })
    .where("id", "=", id)
    .executeTakeFirst();
  // It was signed out a moment ago. Throwing leaves the code unused.
  if (numUpdatedRows === 0n) throw new ApiError("UNAUTHENTICATED");
}

/** Staff only: a student who lost their phone would need support to get back in, and there is none yet. */
async function requireSetup(request: Request): Promise<Session> {
  const session = await requireSession(request);
  const { nextStep } = session.viewer;
  if (nextStep !== null) return requireStep(request, "setUpSecondStep");
  if (!session.isStaff) throw new ApiError("ACTION_FORBIDDEN");
  requireProof(session, { replacing: true });
  return session;
}

/** Makes a key once the emailed code is right, so that a stolen password is not enough. An old key works until the end. */
export async function startSecondStepSetup(
  request: Request,
  challengeId: string,
  typed: string,
): Promise<{ body: z.infer<typeof secondStepSetupResponseSchema>; session: Session }> {
  const session = await requireSetup(request);
  const { personId } = session;
  const setupKey = newKey();
  const pending = { pendingKey: encryptKey(setupKey, personId), pendingExpiresAt: new Date(Date.now() + setupTime) };
  const isRight = await signInDatabase()
    .transaction()
    .execute(async (transaction) => {
      if (!(await consumeCode(transaction, challengeId, typed, { purpose: "secondStep", userId: personId }))) return false;
      await transaction
        .insertInto("identity.secondSteps")
        .values({ userId: personId, ...pending })
        .onConflict((conflict) => conflict.column("userId").doUpdateSet(pending))
        .execute();
      return true;
    });
  if (!isRight) throw new ApiError("CODE_INVALID");
  return { body: { setupKey, accountLabel: partlyHidden(session.email) }, session };
}

/** Turns the new key on once the app shows the right code, and replaces every backup code. */
export async function confirmSecondStepSetup(
  request: Request,
  typed: string,
): Promise<{ body: z.infer<typeof confirmSecondStepSetupResponseSchema>; session: Session }> {
  const session = await requireSetup(request);
  const { personId } = session;
  const token = newToken();
  const backupCodes = newBackupCodes();
  const guess = async () => {
    const isRight = await signInDatabase()
      .transaction()
      .execute(async (transaction) => {
        const secondStep = await lockSecondStep(transaction, personId);
        if (!secondStep?.pendingKey || secondStep.pendingExpiresAt! <= new Date()) return false;
        const slot = timeSlotOf(typed, decryptKey(secondStep.pendingKey, personId));
        if (slot === null) return false;
        await transaction
          .updateTable("identity.secondSteps")
          .set({
            encryptedKey: secondStep.pendingKey,
            confirmedAt: new Date(),
            lastTimeSlot: slot,
            pendingKey: null,
            pendingExpiresAt: null,
          })
          .where("userId", "=", personId)
          .execute();
        await transaction.deleteFrom("identity.backupCodes").where("userId", "=", personId).execute();
        await transaction
          .insertInto("identity.backupCodes")
          .values(backupCodes.map((code) => ({ userId: personId, codeHash: hashBackupCode(code, personId), usedAt: null })))
          .execute();
        await markConfirmed(transaction, session, token);
        await recordChange(transaction, personId, "account.secondStepSet");
        return true;
      });
    if (!isRight) throw new ApiError("CODE_INVALID");
  };
  await limitGuesses(secondStepAttempts(personId), guess);
  tellOwner(personId, "secondStepOn");
  const next = await withNewToken(token.token);
  return { body: { backupCodes, viewer: next.viewer }, session: next };
}
