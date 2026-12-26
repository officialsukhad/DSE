import { z } from "zod";
import { locales } from "../i18n/locales";

/** Pieces shared by the sign-in, account and staff requests. The order of sign-in is in docs/contracts/s02-web-proposal.md. */

export const emailSchema = z.string().trim().max(254).pipe(z.email());

/** For choosing a password. The server also refuses common and leaked ones, as `TOO_COMMON`. */
export const newPasswordSchema = z.string().min(15).max(128);

/** For typing an existing password. It has no minimum, so that a short guess is only ever a wrong password. */
export const currentPasswordSchema = z.string().min(1).max(128);

/** Any script. Spaces at the ends and the Unicode form are settled here, so that comparing ignores them. */
export const nameSchema = z
  .string()
  .normalize("NFC")
  .trim()
  .min(1)
  .max(100)
  .regex(/^\P{Cc}*$/u);

/** The person chooses. Nobody guesses it from the names. */
export const nameOrderSchema = z.enum(["firstNameFirst", "lastNameFirst"]);

/** One international number, such as `+85200000000`. The server also checks that it can exist. */
export const phoneSchema = z.string().regex(/^\+[1-9]\d{6,14}$/);

/** The language of a message that a request sends. */
export const languageSchema = z.enum(locales);

/**
 * Which text about news and offers was on the page, such as `registration-1`, and the language it was in.
 * The rules are in "Proof of the marketing choice" in docs/contracts/s02-web-proposal.md.
 */
export const marketingShownSchema = (page: "registration" | "account") =>
  z.strictObject({ wording: z.string().max(30).regex(new RegExp(`^${page}-[1-9][0-9]*$`)), language: languageSchema });

/** A code sent by email, or shown by an authenticator app. */
export const codeSchema = z.string().regex(/^\d{6}$/);

/**
 * The reply to every request that sends a code. It never holds the code.
 * An unknown email gets one that looks and behaves the same.
 */
export const codeChallengeSchema = z.strictObject({
  challengeId: z.string().min(1).max(200),
  /** Partly hidden. For registration, recovery and a new email, it is what the person typed. */
  destination: z.string().min(1),
  expiresInSeconds: z.int().nonnegative(),
  resendInSeconds: z.int().nonnegative(),
});

export type CodeChallenge = z.infer<typeof codeChallengeSchema>;

/** The body of every request that confirms a sent code. */
export const confirmCodeRequestSchema = z.strictObject({
  challengeId: codeChallengeSchema.shape.challengeId,
  code: codeSchema,
});

/** Which terms and privacy texts a person accepted, or which are current. */
export const legalVersionsSchema = z.strictObject({
  terms: z.string().min(1).max(50),
  privacy: z.string().min(1).max(50),
});
