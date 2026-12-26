import "server-only";
import type { z } from "zod";
import type { detailsRequestSchema, detailsResponseSchema } from "../../contracts/account";
import type { CodeChallenge } from "../../contracts/identity";
import type { Locale } from "../../i18n/locales";
import { asPerson, signInDatabase } from "../database/access";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { sendMessage } from "../messages/messages";
import { createCode, findRepeat, fingerprint, requestKey, toChallenge, consumeCode } from "./codes";
import { checkDetails, partlyHidden } from "./details";
import { refreshed, requireSession, requireStep, type Session } from "./session";
import { currentTerms } from "./terms";

/** Sends a code to the person's email, or to the phone that still needs one. */
export async function sendCode(
  request: Request,
  purpose: "email" | "phone",
  language: Locale,
  idempotencyKey: string,
): Promise<{ challenge: CodeChallenge; session: Session }> {
  const session = await requireStep(request, purpose === "email" ? "verifyEmail" : "verifyPhone");
  const { personId } = session;
  const codeRequest = { key: requestKey(purpose, personId, idempotencyKey), fingerprint: fingerprint(language) };
  const database = signInDatabase();
  const reply = (code: Parameters<typeof toChallenge>[0], destination: string) => ({
    challenge: toChallenge(code, partlyHidden(destination)),
    session,
  });

  const made = await database.transaction().execute(async (transaction) => {
    // Two requests at once wait here, so the second sees what the first did.
    const { email } = await transaction
      .selectFrom("identity.users")
      .select("email")
      .where("id", "=", personId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const earlier = await findRepeat(transaction, codeRequest);
    if (earlier) return { earlier };
    const destination = purpose === "email" ? email : await phoneToVerify(transaction, personId);
    const code = await createCode(transaction, { purpose, userId: personId }, destination, codeRequest);
    return { code, destination };
  });
  if (made.earlier) return reply(made.earlier, made.earlier.destination);

  const { code, destination } = made;
  try {
    const message = { to: destination, language, code: code.code };
    await sendMessage(
      purpose === "email"
        ? { ...message, channel: "email", kind: "emailCode" }
        : { ...message, channel: "sms", kind: "phoneCode" },
    );
  } catch (error) {
    // Nothing arrived, so trying again must not have to wait.
    await database.deleteFrom("identity.codes").where("id", "=", code.id).execute();
    throw new ApiError("PROVIDER_UNAVAILABLE", { cause: error });
  }
  return reply(code, destination);
}

async function phoneToVerify(transaction: Parameters<typeof createCode>[0], personId: string): Promise<string> {
  const phone = await transaction
    .selectFrom("app.phones")
    .select("pendingNumber")
    .where("personId", "=", personId)
    .executeTakeFirst();
  if (!phone?.pendingNumber) throw new ApiError("CONFLICT");
  return phone.pendingNumber;
}

export async function confirmEmail(request: Request, challengeId: string, typed: string): Promise<Session> {
  const session = await requireStep(request, "verifyEmail");
  const isRight = await signInDatabase()
    .transaction()
    .execute(async (transaction) => {
      const code = await consumeCode(transaction, challengeId, typed, { purpose: "email", userId: session.personId });
      if (!code) return false;
      const { numUpdatedRows } = await transaction
        .updateTable("identity.users")
        .set({ emailVerified: true })
        .where("id", "=", session.personId)
        // The code proves only the address it went to.
        .where("email", "=", code.destination)
        .executeTakeFirst();
      return numUpdatedRows > 0;
    });
  if (!isRight) throw new ApiError("CODE_INVALID");
  return refreshed(request, session);
}

export async function confirmPhone(request: Request, challengeId: string, typed: string): Promise<Session> {
  const session = await requireStep(request, "verifyPhone");
  const { personId } = session;
  const before = await signInDatabase()
    .transaction()
    .execute(async (transaction) => {
      const phone = await transaction
        .selectFrom("app.phones")
        .select("verifiedNumber")
        .where("personId", "=", personId)
        .forUpdate()
        .executeTakeFirst();
      const code = await consumeCode(transaction, challengeId, typed, { purpose: "phone", userId: personId });
      if (!phone || !code) return null;
      const now = new Date();
      const { numUpdatedRows } = await transaction
        .updateTable("app.phones")
        .set({ verifiedNumber: code.destination, verifiedAt: now, pendingNumber: null, updatedAt: now })
        .where("personId", "=", personId)
        // The person may have corrected the number after this code was sent.
        .where("pendingNumber", "=", code.destination)
        .executeTakeFirst();
      return numUpdatedRows > 0 ? phone : null;
    });
  if (!before) throw new ApiError("CODE_INVALID");
  if (before.verifiedNumber) tellOwner(personId);
  return refreshed(request, session);
}

type Terms = typeof currentTerms;

export async function acceptTerms(request: Request, accepted: Terms): Promise<Session> {
  const session = await requireSession(request);
  if (accepted.terms !== currentTerms.terms || accepted.privacy !== currentTerms.privacy) throw new ApiError("CONFLICT");
  const { nextStep } = session.viewer;
  if (nextStep !== "acceptTerms") {
    // The first reply may have been lost, so accepting the same terms again is fine.
    if (await hasAcceptedCurrentTerms(session.personId)) return session;
    await requireStep(request, "acceptTerms");
  }
  await asPerson(session.personId, (transaction) =>
    transaction
      .insertInto("app.consents")
      .values([
        { personId: session.personId, kind: "terms", version: currentTerms.terms, given: true },
        { personId: session.personId, kind: "privacy", version: currentTerms.privacy, given: true },
      ])
      .execute(),
  );
  return refreshed(request, session);
}

function hasAcceptedCurrentTerms(personId: string): Promise<boolean> {
  return asPerson(personId, async (transaction) => {
    const rows = await transaction
      .selectFrom("app.consents")
      .select("id")
      .where((row) =>
        row.or([
          row.and([row("kind", "=", "terms"), row("version", "=", currentTerms.terms)]),
          row.and([row("kind", "=", "privacy"), row("version", "=", currentTerms.privacy)]),
        ]),
      )
      .execute();
    return rows.length >= 2;
  });
}

type Details = z.infer<typeof detailsRequestSchema>;
type DetailsResponse = z.infer<typeof detailsResponseSchema>;
type DifferentField = Extract<DetailsResponse, { outcome: "needsConfirmation" }>["differentFields"][number];

/** Compares the typed name and phone with the saved ones, and saves them once the person has confirmed any change. */
export async function saveDetails(request: Request, details: Details): Promise<{ body: DetailsResponse; session: Session }> {
  const session = await requireSession(request);
  const { nextStep } = session.viewer;
  // At the phone step the person may still correct what they typed.
  if (nextStep !== "confirmDetails" && nextStep !== "verifyPhone" && nextStep !== null) {
    await requireStep(request, "confirmDetails", "verifyPhone");
  }
  const fields = checkDetails(details);
  if (fields.length > 0) throw new ApiError("VALIDATION_FAILED", { fields });

  const { personId } = session;
  const result = await asPerson(personId, async (transaction) => {
    const profile = await transaction.selectFrom("app.profiles").selectAll().forUpdate().executeTakeFirst();
    const phone = await transaction.selectFrom("app.phones").selectAll().executeTakeFirst();
    const { firstName, lastName, confirmChanges } = details;
    const nameOrder = details.nameOrder ?? profile?.nameOrder;
    // Nobody guesses it, so it must be sent once.
    if (!nameOrder) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "nameOrder", code: "REQUIRED" }] });

    const different: DifferentField[] = [];
    if (profile && profile.firstName !== firstName) different.push("firstName");
    if (profile && profile.lastName !== lastName) different.push("lastName");
    if (phone && ![phone.verifiedNumber, phone.pendingNumber].includes(details.phone)) different.push("phone");
    const changesOrder = profile !== undefined && profile.nameOrder !== nameOrder;
    // Later changes need the password again, which S02.3 builds.
    if (nextStep === null && (different.length > 0 || changesOrder)) throw new ApiError("FEATURE_UNAVAILABLE");
    if (different.length > 0 && !confirmChanges) return { differentFields: different };

    const updatedAt = new Date();
    if (!profile) await transaction.insertInto("app.profiles").values({ personId, firstName, lastName, nameOrder }).execute();
    else if (different.length > 0 || changesOrder) {
      await transaction.updateTable("app.profiles").set({ firstName, lastName, nameOrder, updatedAt }).execute();
    }
    // Typing the verified number again drops a new one that was never confirmed.
    const pendingNumber = details.phone === phone?.verifiedNumber ? null : details.phone;
    if (!phone) await transaction.insertInto("app.phones").values({ personId, pendingNumber }).execute();
    else if (phone.pendingNumber !== pendingNumber) {
      await transaction.updateTable("app.phones").set({ pendingNumber, updatedAt }).execute();
    }
    return { changedName: different.some((field) => field !== "phone"), pendingNumber };
  });
  if ("differentFields" in result) {
    return { body: { outcome: "needsConfirmation", differentFields: result.differentFields! }, session };
  }

  if (result.changedName) tellOwner(personId);
  if (nextStep !== null) {
    await endOtherPhoneCodes(personId, result.pendingNumber!);
    await signInDatabase()
      .updateTable("identity.sessions")
      .set({ detailsConfirmedAt: new Date() })
      .where("id", "=", session.id)
      .execute();
  }
  const next = await refreshed(request, session);
  return {
    body: { outcome: "saved", viewer: next.viewer, phoneCodeRequired: result.pendingNumber !== null },
    session: next,
  };
}

/** Ends codes sent to any number but this one. The wait before the next code still counts them. */
async function endOtherPhoneCodes(personId: string, number: string | null): Promise<void> {
  await signInDatabase()
    .updateTable("identity.codes")
    .set({ endedAt: new Date() })
    .where("userId", "=", personId)
    .where("purpose", "=", "phone")
    .where("endedAt", "is", null)
    .$if(number !== null, (query) => query.where("destination", "!=", number!))
    .execute();
}

/** Warns the account's owner by email, in case someone else made the change. */
function tellOwner(personId: string): void {
  afterReply("identity.messageFailed", async () => {
    const { email, language } = await signInDatabase()
      .selectFrom("identity.users")
      .select(["email", "language"])
      .where("id", "=", personId)
      .executeTakeFirstOrThrow();
    await sendMessage({ channel: "email", to: email, language, kind: "detailsChanged" });
  });
}
