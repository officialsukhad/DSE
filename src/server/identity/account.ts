import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type {
  Account,
  changeEmailRequestSchema,
  marketingConsentRequestSchema,
  parentContactRequestSchema,
  parentContactSchema,
} from "../../contracts/account";
import type { CodeChallenge } from "../../contracts/identity";
import { asPerson, signInDatabase } from "../database/access";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { limitGuesses, limitUses } from "../limits/attempts";
import { countEmail } from "../limits/emails";
import { emailsSent, emailsTo, passwordAttempts } from "../limits/limits";
import { networkOf } from "../limits/network";
import { sendMessage } from "../messages/messages";
import { recordChange } from "./audit";
import { consumeCode, createCode, endCodes, findRepeat, fingerprint, requestKey, toChallenge } from "./codes";
import { checkContact } from "./details";
import { checkMarketingShown } from "./marketing";
import { tellOwner } from "./owner";
import { hashPassword, isTooCommon, verifyPassword } from "./passwords";
import { isDuplicate } from "./registration";
import { newToken, requireProof, requireReady, withNewToken, type Session } from "./session";

type ParentContact = z.infer<typeof parentContactSchema>;

/** Everything the person may see about their own account. */
export async function readAccount({ personId, email, hasSecondStep }: Session): Promise<Account> {
  return asPerson(personId, async (transaction) => {
    const { firstName, lastName, nameOrder } = await transaction
      .selectFrom("app.profiles")
      .selectAll()
      .executeTakeFirstOrThrow();
    const phone = await transaction.selectFrom("app.phones").select("number").executeTakeFirstOrThrow();
    const consents = await transaction
      .selectFrom("app.consents")
      .distinctOn("kind")
      .select(["kind", "version", "given", "recordedAt"])
      .orderBy("kind")
      .orderBy("recordedAt", "desc")
      .orderBy("id", "desc")
      .execute();
    const latest = new Map(consents.map((consent) => [consent.kind, consent]));
    const [terms, privacy] = [latest.get("terms")!, latest.get("privacy")!];
    const contact = await transaction.selectFrom("app.parentContacts").selectAll().executeTakeFirst();
    return {
      firstName,
      lastName,
      nameOrder,
      email,
      phone: phone.number,
      acceptedTerms: {
        terms: terms.version!,
        privacy: privacy.version!,
        acceptedAt: new Date(Math.max(terms.recordedAt.getTime(), privacy.recordedAt.getTime())).toISOString(),
      },
      marketingConsent: latest.get("marketing")?.given ?? false,
      secondStepOn: hasSecondStep,
      parentContact: contact ? toContact(contact) : null,
    };
  });
}

const toContact = ({ name, phone, changedAt }: { name: string; phone: string; changedAt: Date }): ParentContact => ({
  name,
  phone,
  changedAt: changedAt.toISOString(),
});

/** Every change is a new row, with the text that was shown. Choosing the same again adds none. */
export async function saveMarketingConsent(
  { personId }: Session,
  { marketingConsent: given, marketingShown: shown }: z.infer<typeof marketingConsentRequestSchema>,
): Promise<void> {
  const fields = checkMarketingShown(shown);
  if (fields.length > 0) throw new ApiError("VALIDATION_FAILED", { fields });
  await asPerson(personId, async (transaction) => {
    // Two requests at once wait here, so that the second sees the first one's choice.
    await transaction.selectFrom("app.profiles").select("personId").forUpdate().execute();
    const last = await transaction
      .selectFrom("app.consents")
      .select("given")
      .where("kind", "=", "marketing")
      .orderBy("recordedAt", "desc")
      .orderBy("id", "desc")
      .limit(1)
      .executeTakeFirst();
    if ((last?.given ?? false) === given) return;
    await transaction
      .insertInto("app.consents")
      .values({ personId, kind: "marketing", version: shown?.wording ?? null, language: shown?.language ?? null, given })
      .execute();
  });
}

/** Only a student has a parent contact. It must be hard to change, or a stranger could name themselves. */
async function requireStudentWithProof(request: Request): Promise<Session> {
  const session = await requireReady(request);
  if (!session.viewer.workspaces.includes("student")) throw new ApiError("ACTION_FORBIDDEN");
  requireProof(session);
  return session;
}

export async function saveParentContact(
  request: Request,
  { name, phone }: z.infer<typeof parentContactRequestSchema>,
): Promise<{ contact: ParentContact; session: Session }> {
  const session = await requireStudentWithProof(request);
  const fields = checkContact({ name, phone });
  if (fields.length > 0) throw new ApiError("VALIDATION_FAILED", { fields });
  const { personId } = session;
  const { contact, isChanged } = await asPerson(personId, async (transaction) => {
    const changed = await transaction
      .insertInto("app.parentContacts")
      .values({ personId, name, phone })
      .onConflict((conflict) =>
        conflict
          .column("personId")
          .doUpdateSet({ name, phone, changedAt: new Date() })
          // Saving the same contact again must not start the 7 days again.
          .where(sql<boolean>`(parent_contacts.name, parent_contacts.phone) <> (excluded.name, excluded.phone)`),
      )
      .returningAll()
      .executeTakeFirst();
    if (changed) await recordChange(transaction, personId, "account.parentContactSaved");
    const saved = changed ?? (await transaction.selectFrom("app.parentContacts").selectAll().executeTakeFirstOrThrow());
    return { contact: saved, isChanged: changed !== undefined };
  });
  if (isChanged) tellOwner(personId, "parentContactChanged");
  return { contact: toContact(contact), session };
}

export async function removeParentContact(request: Request): Promise<Session> {
  const session = await requireStudentWithProof(request);
  const isRemoved = await asPerson(session.personId, async (transaction) => {
    const { numDeletedRows } = await transaction.deleteFrom("app.parentContacts").executeTakeFirst();
    if (numDeletedRows === 0n) return false;
    await recordChange(transaction, session.personId, "account.parentContactRemoved");
    return true;
  });
  if (isRemoved) tellOwner(session.personId, "parentContactChanged");
  return session;
}

/** Counts as confirmed for 10 minutes, in this session only. */
export async function confirmPassword(request: Request, password: string): Promise<Session> {
  const session = await requireReady(request);
  const database = signInDatabase();
  await limitGuesses(passwordAttempts(session.email, networkOf(request.headers)), async () => {
    const credentials = await database
      .selectFrom("identity.credentials")
      .select("password")
      .where("userId", "=", session.personId)
      .executeTakeFirst();
    if (!credentials || !(await verifyPassword(credentials.password, password))) throw new ApiError("SIGN_IN_FAILED");
  });
  await database
    .updateTable("identity.sessions")
    .set({ passwordConfirmedAt: new Date() })
    .where("id", "=", session.id)
    .execute();
  return session;
}

/** Signs out every other session, and gives this one a new token. */
export async function changePassword(request: Request, newPassword: string): Promise<Session> {
  const session = await requireReady(request);
  requireProof(session);
  const { personId, email } = session;
  if (await isTooCommon(newPassword, email)) {
    throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "newPassword", code: "TOO_COMMON" }] });
  }
  const password = await hashPassword(newPassword);
  const token = newToken();
  await signInDatabase()
    .transaction()
    .execute(async (transaction) => {
      const { numUpdatedRows } = await transaction
        .updateTable("identity.sessions")
        .set({ ...token, passwordConfirmedAt: new Date() })
        .where("id", "=", session.id)
        .executeTakeFirst();
      // Another device signed this one out, or changed the password, a moment ago.
      if (numUpdatedRows === 0n) throw new ApiError("UNAUTHENTICATED");
      await transaction
        .updateTable("identity.credentials")
        .set({ password, updatedAt: new Date() })
        .where("userId", "=", personId)
        .execute();
      await transaction
        .deleteFrom("identity.sessions")
        .where("userId", "=", personId)
        .where("id", "!=", session.id)
        .execute();
      await endCodes(transaction, personId, email);
      await recordChange(transaction, personId, "account.passwordChanged");
    });
  tellOwner(personId, "passwordChanged");
  return withNewToken(token.token);
}

/** The reply is the same for an email that has an account. Its owner is told, and nothing changes. */
export async function startEmailChange(
  request: Request,
  { email: typed, language }: z.infer<typeof changeEmailRequestSchema>,
  idempotencyKey: string,
): Promise<{ challenge: CodeChallenge; session: Session }> {
  const session = await requireReady(request);
  requireProof(session);
  const { personId } = session;
  const email = typed.toLowerCase();
  const codeRequest = { key: requestKey("newEmail", personId, idempotencyKey), fingerprint: fingerprint(email, language) };
  const database = signInDatabase();
  const earlier = await findRepeat(database, codeRequest);
  if (earlier) return { challenge: toChallenge(earlier, typed), session };

  const network = networkOf(request.headers);
  // Counted for the person too, so that one account cannot write to many strangers.
  const counts = [...emailsSent(email, network), ...emailsTo(`from:${personId}`)];
  const save = () =>
    database.transaction().execute(async (transaction) => {
      // Two requests at once wait here, so the second sees what the first did.
      await transaction.updateTable("identity.users").set({ language }).where("id", "=", personId).execute();
      const repeat = await findRepeat(transaction, codeRequest);
      if (repeat) return { repeat };
      return { code: await createCode(transaction, { purpose: "newEmail", userId: personId }, email, codeRequest) };
    });
  const { repeat, code } = await limitUses(
    counts,
    () => countEmail("other", save, ({ repeat }) => !repeat),
    ({ repeat }) => !repeat,
  );
  if (repeat) return { challenge: toChallenge(repeat, typed), session };
  afterReply("identity.messageFailed", async () => {
    const owner = await database
      .selectFrom("identity.users")
      .select("language")
      .where("email", "=", email)
      .executeTakeFirst();
    const address = { to: email };
    if (owner) await sendMessage({ ...address, language: owner.language, kind: "emailInUse" });
    else await sendMessage({ ...address, language, kind: "newEmailCode", code: code.code });
  });
  return { challenge: toChallenge(code, typed), session };
}

export async function confirmEmailChange(request: Request, challengeId: string, typed: string): Promise<Session> {
  const session = await requireReady(request);
  requireProof(session);
  const { personId, email: old } = session;
  const isChanged = await signInDatabase()
    .transaction()
    .execute(async (transaction) => {
      const code = await consumeCode(transaction, challengeId, typed, { purpose: "newEmail", userId: personId });
      if (!code) return false;
      await transaction
        .updateTable("identity.users")
        .set({ email: code.destination, emailVerified: true })
        .where("id", "=", personId)
        .execute();
      // One sent to the old address must not open the account any more.
      await endCodes(transaction, personId, old);
      await recordChange(transaction, personId, "account.emailChanged");
      return true;
    })
    .catch((error: unknown) => {
      // Someone else took the address first. It looks like any other wrong code.
      if (isDuplicate(error)) return false;
      throw error;
    });
  if (!isChanged) throw new ApiError("CODE_INVALID");
  tellOwner(personId, "emailChanged", old);
  return session;
}
