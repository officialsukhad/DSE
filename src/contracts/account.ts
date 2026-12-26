import { z } from "zod";
import { pageSchema } from "./api";
import {
  codeSchema,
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
import { viewerSchema } from "./viewer";

/** `POST /account/terms`. A version that is no longer current is a `CONFLICT`. */
export const acceptTermsRequestSchema = legalVersionsSchema;

/** `PUT /account/details`. Used at sign-in while the name or phone is missing, and when changing one later. */
export const detailsRequestSchema = z.strictObject({
  firstName: nameSchema,
  /** Null for someone with one name. */
  lastName: nameSchema.nullable(),
  /** Can be left out when a name is saved, which keeps its order. */
  nameOrder: nameOrderSchema.optional(),
  phone: phoneSchema,
  /** False at first. True once the person has seen which details differ and wants to change them. */
  confirmChanges: z.boolean(),
});

/** `needsConfirmation` names the details that differ from the saved ones. Nothing has changed yet. */
export const detailsResponseSchema = z.discriminatedUnion("outcome", [
  z.strictObject({ outcome: z.literal("saved"), viewer: viewerSchema }),
  z.strictObject({
    outcome: z.literal("needsConfirmation"),
    differentFields: z.array(z.enum(["firstName", "lastName", "phone"])).min(1),
  }),
]);

/** `PUT /account/parent-contact`. A detail on the student's account. It gives the parent no account or access. */
export const parentContactRequestSchema = z.strictObject({ name: nameSchema, phone: phoneSchema });

/** The reply to `PUT /account/parent-contact`, and part of `GET /account`. */
export const parentContactSchema = parentContactRequestSchema.extend({
  /** Support cannot rely on a contact until 7 days after this. */
  changedAt: z.iso.datetime(),
});

/** `GET /account`. Only ever the signed-in person's own. */
export const accountResponseSchema = z.strictObject({
  firstName: nameSchema,
  lastName: nameSchema.nullable(),
  nameOrder: nameOrderSchema,
  email: emailSchema,
  phone: phoneSchema,
  acceptedTerms: legalVersionsSchema.extend({ acceptedAt: z.iso.datetime() }),
  marketingConsent: z.boolean(),
  secondStepOn: z.boolean(),
  parentContact: parentContactSchema.nullable(),
});

export type Account = z.infer<typeof accountResponseSchema>;

/** `PUT /account/marketing-consent` */
export const marketingConsentRequestSchema = z.strictObject({
  marketingConsent: z.boolean(),
  /** Optional only until the page sends it. Then it becomes required. */
  marketingShown: marketingShownSchema("account").optional(),
});

/** `POST /account/confirm-password` */
export const confirmPasswordRequestSchema = z.strictObject({ password: currentPasswordSchema });

/** `PUT /account/password` */
export const changePasswordRequestSchema = z.strictObject({ newPassword: newPasswordSchema });

/** `POST /account/email`. The reply is the same when the email already has an account. */
export const changeEmailRequestSchema = z.strictObject({ email: emailSchema, language: languageSchema });

/** The reply to `POST /account/second-step`. The key goes into an authenticator app and is not shown again. */
export const secondStepSetupResponseSchema = z.strictObject({
  setupKey: z.string().regex(/^[A-Z2-7]{16,}$/),
  /** The person's email, partly hidden. The authenticator app shows it, so that they know which account a code is for. */
  accountLabel: z.string().min(1),
});

/** `POST /account/second-step/confirm`. Only a code from the authenticator app proves that it works. */
export const confirmSecondStepSetupRequestSchema = z.strictObject({ code: codeSchema });

/** The backup codes are shown once. The viewer says which sign-in step is next, if any. */
export const confirmSecondStepSetupResponseSchema = z.strictObject({
  backupCodes: z.array(z.string().min(6).max(32)).min(1),
  viewer: viewerSchema,
});

/** One signed-in browser. It shows no address or location. */
export const deviceSchema = z.strictObject({
  id: z.string().min(1),
  /** Null when the browser does not say. */
  browser: z.string().min(1).nullable(),
  system: z.string().min(1).nullable(),
  lastUsedAt: z.iso.datetime(),
  current: z.boolean(),
});

export type Device = z.infer<typeof deviceSchema>;

/** `GET /account/devices` */
export const devicesResponseSchema = pageSchema(deviceSchema);
