import "server-only";
import type { z } from "zod";
import type { detailsRequestSchema, detailsResponseSchema } from "../../contracts/account";
import type { CodeChallenge } from "../../contracts/identity";
import type { Locale } from "../../i18n/locales";
import { asPerson, signInDatabase } from "../database/access";
import { ApiError } from "../http/api-error";
import { limitUses } from "../limits/attempts";
import { countEmail } from "../limits/emails";
import { differentDetails, emailsSent, smsSent } from "../limits/limits";
import { networkOf } from "../limits/network";
import { sendMessage } from "../messages/messages";
import { recordChange } from "./audit";
import { createCode, findRepeat, fingerprint, requestKey, toChallenge, consumeCode } from "./codes";
import { checkDetails, partlyHidden, savedPhone } from "./details";
import { tellOwner } from "./owner";
import { refreshed, requireProof, requireSession, requireStep, type Session } from "./session";
import { currentTerms } from "./terms";

/** What an emailed code is for now: verifying the email, or setting up a second step. */
async function emailPurpose(request: Request, { viewer, isStaff }: Session): Promise<"email" | "secondStep"> {
  if (viewer.nextStep === "setUpSecondStep" || (viewer.nextStep === null && isStaff)) return "secondStep";
  await requireStep(request, "verifyEmail");
  return "email";
}

/** Sends a code to the person's email, or to the phone that still needs one. */
export async function sendCode(
  request: Request,
  channel: "email" | "phone",
  language: Locale,
  idempotencyKey: string,
): Promise<{ challenge: CodeChallenge; session: Session }> {
  const session = channel === "email" ? await requireSession(request) : await requireStep(request, "verifyPhone");
  const purpose = channel === "email" ? await emailPurpose(request, session) : "phone";
  const { personId, email } = session;
  const codeRequest = { key: requestKey(purpose, personId, idempotencyKey), fingerprint: fingerprint(language) };
  const database = signInDatabase();
  const reply = (code: Parameters<typeof toChallenge>[0], destination: string) => ({
    challenge: toChallenge(code, partlyHidden(destination)),
    session,
  });

  const earlier = await findRepeat(database, codeRequest);
  if (earlier) return reply(earlier, earlier.destination);

  const destination = channel === "email" ? email : await phoneToVerify(personId);
  const network = networkOf(request.headers);
  const counts = channel === "email" ? emailsSent(email, network) : smsSent(personId, destination, network);
  const send = async () => {
    const made = await database.transaction().execute(async (transaction) => {
      // Two requests at once wait here, so the second sees what the first did.
      await transaction.updateTable("identity.users").set({ language }).where("id", "=", personId).execute();
      const repeat = await findRepeat(transaction, codeRequest);
      if (repeat) return { repeat };
      return { code: await createCode(transaction, { purpose, userId: personId }, destination, codeRequest) };
    });
    if (made.repeat) return made;
    try {
      const message = { to: destination, language, code: made.code.code };
      await sendMessage(
        channel === "phone"
          ? { ...message, channel: "sms", kind: "phoneCode" }
          : { ...message, channel: "email", kind: purpose === "email" ? "emailCode" : "secondStepCode" },
      );
    } catch (error) {
      // Nothing arrived, so trying again must not have to wait.
      await database.deleteFrom("identity.codes").where("id", "=", made.code.id).execute();
      throw new ApiError("PROVIDER_UNAVAILABLE", { cause: error });
    }
    return made;
  };
  const { repeat, code } = await limitUses(
    counts,
    () => (channel === "email" ? countEmail("other", send, ({ repeat }) => !repeat) : send()),
    ({ repeat }) => !repeat,
  );
  return repeat ? reply(repeat, repeat.destination) : reply(code, destination);
}

async function phoneToVerify(personId: string): Promise<string> {
  const phone = await signInDatabase()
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
      if (numUpdatedRows === 0n) return null;
      if (phone.verifiedNumber) await recordChange(transaction, personId, "account.phoneChanged");
      return phone;
    });
  if (!before) throw new ApiError("CODE_INVALID");
  if (before.verifiedNumber) tellOwner(personId, "detailsChanged");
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
  if (nextStep !== null) await requireStep(request, "confirmDetails");
  const fields = checkDetails(details);
  if (fields.length > 0) throw new ApiError("VALIDATION_FAILED", { fields });

  const { personId } = session;
  const save = () =>
    asPerson(personId, async (transaction) => {
      const profile = await transaction.selectFrom("app.profiles").selectAll().forUpdate().executeTakeFirst();
      const phone = await transaction.selectFrom("app.phones").selectAll().executeTakeFirst();
      const { firstName, lastName, confirmChanges } = details;
      const nameOrder = details.nameOrder ?? profile?.nameOrder;
      // Nobody guesses it, so it must be sent once.
      if (!nameOrder) throw new ApiError("VALIDATION_FAILED", { fields: [{ path: "nameOrder", code: "REQUIRED" }] });

      const different: DifferentField[] = [];
      if (profile && profile.firstName !== firstName) different.push("firstName");
      if (profile && profile.lastName !== lastName) different.push("lastName");
      if (phone && savedPhone(phone) !== details.phone) different.push("phone");
      const changesOrder = profile !== undefined && profile.nameOrder !== nameOrder;
      // At sign-in, the password was typed a moment ago.
      if (nextStep === null && (different.length > 0 || changesOrder)) requireProof(session);
      if (different.length > 0 && !confirmChanges) return { different };

      const updatedAt = new Date();
      if (!profile) await transaction.insertInto("app.profiles").values({ personId, firstName, lastName, nameOrder }).execute();
      else if (different.length > 0 || changesOrder) {
        const changesName = changesOrder || different.some((field) => field !== "phone");
        await transaction.updateTable("app.profiles").set({ firstName, lastName, nameOrder, updatedAt }).execute();
        if (changesName) await recordChange(transaction, personId, "account.nameChanged");
      }
      if (!phone) await transaction.insertInto("app.phones").values({ personId, pendingNumber: details.phone }).execute();
      else if (different.includes("phone")) {
        await transaction.updateTable("app.phones").set({ pendingNumber: details.phone, updatedAt }).execute();
        await recordChange(transaction, personId, "account.phoneChanged");
      }
      return { different, isSaved: true };
    });
  // The reply says what differs, so someone with a stolen password could guess the saved phone.
  const { different, isSaved } = await limitUses(differentDetails(personId), save, ({ different }) => different.length > 0);
  if (!isSaved) return { body: { outcome: "needsConfirmation", differentFields: different }, session };

  if (different.length > 0) tellOwner(personId, "detailsChanged");
  if (nextStep !== null) {
    await signInDatabase()
      .updateTable("identity.sessions")
      .set({ detailsConfirmedAt: new Date() })
      .where("id", "=", session.id)
      .execute();
  }
  const next = await refreshed(request, session);
  return {
    body: { outcome: "saved", viewer: next.viewer, phoneCodeRequired: false },
    session: next,
  };
}
