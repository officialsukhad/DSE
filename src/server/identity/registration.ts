import "server-only";
import type { z } from "zod";
import type { registerRequestSchema } from "../../contracts/auth";
import type { CodeChallenge } from "../../contracts/identity";
import { signInDatabase } from "../database/access";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { isLaunchPaused } from "../launch/gate";
import { limitUses } from "../limits/attempts";
import { countEmail } from "../limits/emails";
import { emailsSent, repeatedRegistrations } from "../limits/limits";
import { sendMessage } from "../messages/messages";
import { signInLibrary } from "./better-auth";
import { codeLifetime, createCode, findRepeat, fingerprint, isUuid, requestKey, toChallenge, consumeCode } from "./codes";
import { checkDetails } from "./details";
import { checkMarketingShown } from "./marketing";
import { hashPassword, isTooCommon, verifyPassword } from "./passwords";
import { endSession, sessionCookies, startedSession, type Session } from "./session";
import { currentTerms, isRegistrationOpen, isSameTerms } from "./terms";

type Registration = z.infer<typeof registerRequestSchema>;
type Waiting = Pick<Registration, "email" | "language">;

const waitingTime = 60 * 60 * 1000;

/**
 * Keeps a registration until its emailed code is entered. No account exists before that.
 * Everything here happens the same way for an email that has an account. Only its owner's message differs.
 */
export async function register(
  registration: Registration,
  idempotencyKey: string,
  network: string,
): Promise<CodeChallenge> {
  const terms = await currentTerms();
  if (!isRegistrationOpen(terms)) throw new ApiError("FEATURE_UNAVAILABLE");
  await refuseWhilePaused();
  const { password, acceptedTerms, ...details } = registration;
  const fields = [...checkDetails(registration), ...checkMarketingShown(details.marketingShown)];
  if (await isTooCommon(password, details.email)) fields.push({ path: "password", code: "TOO_COMMON" });
  if (fields.length > 0) throw new ApiError("VALIDATION_FAILED", { fields });
  if (!isSameTerms(acceptedTerms, terms)) throw new ApiError("CONFLICT");

  const email = details.email.toLowerCase();
  const request = {
    key: requestKey("register", null, idempotencyKey),
    // Leaves the password out: a quick hash of it must not be stored.
    fingerprint: fingerprint(
      email,
      details.firstName,
      details.lastName ?? "",
      String(details.lastName === null),
      details.nameOrder,
      details.phone,
      String(details.marketingConsent),
      details.marketingShown.wording,
      details.marketingShown.language,
      details.language,
    ),
  };
  const repeat = () => repeatedRegistration(request, password, registration.email, network);
  const earlier = await repeat();
  if (earlier) return earlier;

  const save = async () => {
    // Slow, so only once the limits allow it, and before a transaction holds a connection.
    const passwordHash = await hashPassword(password);
    return signInDatabase().transaction().execute(async (transaction) => {
      await transaction.deleteFrom("identity.registrations").where("expiresAt", "<", new Date()).execute();
      const { id } = await transaction
        .insertInto("identity.registrations")
        .values({
          email,
          passwordHash,
          firstName: details.firstName,
          lastName: details.lastName,
          nameOrder: details.nameOrder,
          phone: details.phone,
          termsVersion: acceptedTerms.terms,
          privacyVersion: acceptedTerms.privacy,
          marketingConsent: details.marketingConsent,
          marketingWording: details.marketingShown.wording,
          marketingLanguage: details.marketingShown.language,
          language: details.language,
          expiresAt: new Date(Date.now() + waitingTime),
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return createCode(transaction, { purpose: "registration", registrationId: id }, email, request);
    });
  };
  try {
    const code = await limitUses(emailsSent(email, network), () => countEmail("registration", save));
    afterReply("registration.messageFailed", () => sendRegistrationCode({ ...details, email }, code.code));
    return toChallenge(code, registration.email);
  } catch (error) {
    // The same request arrived twice at once, and the other one won.
    const other = isDuplicate(error) ? await repeat() : null;
    if (other) return other;
    throw error;
  }
}

async function repeatedRegistration(
  request: Parameters<typeof findRepeat>[1],
  password: string,
  destination: string,
  network: string,
): Promise<CodeChallenge | null> {
  const database = signInDatabase();
  const code = await findRepeat(database, request);
  if (!code?.registrationId) return null;
  const { passwordHash } = await database
    .selectFrom("identity.registrations")
    .select("passwordHash")
    .where("id", "=", code.registrationId)
    .executeTakeFirstOrThrow();
  // Checking a password is slow, and nothing else limits a repeated request.
  const isSame = await limitUses(repeatedRegistrations(network), () => verifyPassword(passwordHash, password));
  if (!isSame) throw new ApiError("CONFLICT");
  return toChallenge(code, destination);
}

/** Runs after the reply, because looking up the email here takes longer for one that has an account. */
async function sendRegistrationCode({ email, language }: Waiting, code: string): Promise<void> {
  const owner = await signInDatabase()
    .selectFrom("identity.users")
    .select("language")
    .where("email", "=", email)
    .executeTakeFirst();
  const address = { to: email };
  if (owner) await sendMessage({ ...address, language: owner.language, kind: "alreadyRegistered" });
  else await sendMessage({ ...address, language, kind: "registrationCode", code });
}

/** Also for whoever began before the pause. They can go on once it is over, or begin again. */
async function refuseWhilePaused(): Promise<void> {
  if (await isLaunchPaused(signInDatabase())) throw new ApiError("FEATURE_UNAVAILABLE");
}

/** Sends a new code for a registration that is still waiting. The old code stops working. */
export async function resendRegistrationCode(
  challengeId: string,
  idempotencyKey: string,
  network: string,
): Promise<CodeChallenge> {
  await refuseWhilePaused();
  const database = signInDatabase();
  const request = {
    key: requestKey("resend", null, idempotencyKey),
    fingerprint: fingerprint(challengeId),
  };
  const earlier = await findRepeat(database, request);
  if (earlier) return toChallenge(earlier, earlier.destination);
  if (!isUuid(challengeId)) throw new ApiError("NOT_FOUND");
  const waiting = await database
    .selectFrom("identity.codes")
    .select("destination")
    .where("id", "=", challengeId)
    .where("purpose", "=", "registration")
    .executeTakeFirst();
  if (!waiting) throw new ApiError("NOT_FOUND");
  const resend = () =>
    database.transaction().execute(async (transaction) => {
      const registration = await transaction
        .selectFrom("identity.registrations")
        .select(["id", "email", "language", "expiresAt"])
        .where("id", "=", (query) =>
          query.selectFrom("identity.codes").select("registrationId").where("id", "=", challengeId),
        )
        .where("expiresAt", ">", new Date())
        .forUpdate()
        .executeTakeFirst();
      if (!registration) throw new ApiError("NOT_FOUND");
      const owner = { purpose: "registration", registrationId: registration.id } as const;
      const code = await createCode(transaction, owner, registration.email, request);
      // The registration must not end before its last code does.
      const expiresAt = new Date(Math.max(registration.expiresAt.getTime(), code.createdAt.getTime() + codeLifetime));
      await transaction
        .updateTable("identity.registrations")
        .set({ expiresAt })
        .where("id", "=", registration.id)
        .execute();
      return { code, registration };
    });
  try {
    const { code, registration } = await limitUses(emailsSent(waiting.destination, network), () =>
      countEmail("registration", resend),
    );
    afterReply("registration.messageFailed", () => sendRegistrationCode(registration, code.code));
    return toChallenge(code, registration.email);
  } catch (error) {
    const other = await findRepeat(database, request);
    if (other) return toChallenge(other, other.destination);
    throw error;
  }
}

/** Creates the account and everything on it, or nothing. Then starts its first session. */
export async function confirmRegistration(headers: Headers, challengeId: string, typed: string): Promise<Session> {
  await refuseWhilePaused();
  const userId = await signInDatabase()
    .transaction()
    .execute(async (transaction) => {
      const code = await consumeCode(transaction, challengeId, typed, { purpose: "registration" });
      if (!code?.registrationId) return null;
      const registration = await transaction
        .deleteFrom("identity.registrations")
        .where("id", "=", code.registrationId)
        .returningAll()
        .executeTakeFirstOrThrow();
      const user = await transaction
        .insertInto("identity.users")
        .values({ email: registration.email, emailVerified: true, language: registration.language })
        .onConflict((conflict) => conflict.column("email").doNothing())
        .returning("id")
        .executeTakeFirst();
      // Someone else finished registering this email first. The code goes with the registration.
      if (!user) return null;
      const personId = user.id;
      await transaction
        .insertInto("identity.credentials")
        .values({ userId: personId, accountId: personId, password: registration.passwordHash })
        .execute();
      await transaction
        .insertInto("app.profiles")
        .values({
          personId,
          firstName: registration.firstName,
          lastName: registration.lastName,
          nameOrder: registration.nameOrder,
        })
        .execute();
      await transaction.insertInto("app.phones").values({ personId, number: registration.phone }).execute();
      await transaction
        .insertInto("app.consents")
        .values([
          { personId, kind: "terms", version: registration.termsVersion, given: true },
          { personId, kind: "privacy", version: registration.privacyVersion, given: true },
          {
            personId,
            kind: "marketing",
            version: registration.marketingWording,
            language: registration.marketingLanguage,
            given: registration.marketingConsent,
          },
        ])
        .execute();
      // Everyone who registers is a Student. Nothing in the request can change that.
      await transaction.insertInto("app.workspaceAccess").values({ personId, workspace: "student" }).execute();
      return personId;
    });
  if (!userId) throw new ApiError("CODE_INVALID");

  const { headers: reply } = await signInLibrary().api.startSession({
    body: { userId },
    headers: new Headers({ "User-Agent": headers.get("User-Agent") ?? "" }),
    returnHeaders: true,
  });
  await endSession(headers);
  return startedSession(sessionCookies(reply));
}

export function isDuplicate(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "23505";
}
