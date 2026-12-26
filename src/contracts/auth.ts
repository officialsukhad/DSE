import { z } from "zod";
import {
  codeChallengeSchema,
  confirmCodeRequestSchema,
  currentPasswordSchema,
  emailSchema,
  languageSchema,
  legalVersionsSchema,
  marketingShownSchema,
  nameOrderSchema,
  nameSchema,
  newPasswordSchema,
  phoneSchema,
} from "./identity";

/** `GET /auth/availability`. Read before showing a form, so that nobody fills in one that cannot be sent. */
export const availabilityResponseSchema = z.strictObject({
  registration: z.boolean(),
  recovery: z.boolean(),
  /** The versions to show, and to send back when the person accepts them. */
  currentTerms: legalVersionsSchema,
});

/**
 * `POST /auth/register`. Everyone who registers is a Student.
 * Unknown fields are refused, so a role or workspace sent by hand fails.
 */
export const registerRequestSchema = z.strictObject({
  email: emailSchema,
  password: newPasswordSchema,
  firstName: nameSchema,
  /** Null for someone with one name. */
  lastName: nameSchema.nullable(),
  nameOrder: nameOrderSchema,
  phone: phoneSchema,
  acceptedTerms: legalVersionsSchema,
  marketingConsent: z.boolean(),
  /** Optional only until the page sends it. Then it becomes required. */
  marketingShown: marketingShownSchema("registration").optional(),
  language: languageSchema,
});

export type RegisterRequest = z.infer<typeof registerRequestSchema>;

/** `POST /auth/register/resend`. It never sends the password again. */
export const resendCodeRequestSchema = codeChallengeSchema.pick({ challengeId: true });

/** `POST /auth/sign-in` */
export const signInRequestSchema = z.strictObject({ email: emailSchema, password: currentPasswordSchema });

/** `POST /auth/email-code`. The destination comes from the session. */
export const sendCodeRequestSchema = z.strictObject({ language: languageSchema });

/** `POST /auth/second-step`. An authenticator code or a backup code. The server decides which. */
export const secondStepRequestSchema = z.strictObject({ code: z.string().trim().min(6).max(32) });

/** `POST /auth/recovery` */
export const recoveryRequestSchema = z.strictObject({ email: emailSchema, language: languageSchema });

/** `POST /auth/recovery/confirm` */
export const confirmRecoveryRequestSchema = confirmCodeRequestSchema.extend({ newPassword: newPasswordSchema });
