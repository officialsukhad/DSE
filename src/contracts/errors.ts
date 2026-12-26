/**
 * When repeating a failed request can work.
 * `now` and `afterWait` repeat it unchanged. The others need the person to do something first.
 */
type Retry = "never" | "now" | "afterWait" | "afterSignIn" | "afterConfirming" | "afterProfile" | "afterCorrection" | "afterReload";

interface ErrorDefinition {
  readonly status: number;
  readonly retry: Retry;
  /** Where the web app finds the wording. The server never sends wording. */
  readonly wordingKey: `error.${string}`;
}

/** Every error code the server can send. Each has one meaning. Later stages add their own. */
export const errorDefinitions = {
  UNAUTHENTICATED: { status: 401, retry: "afterSignIn", wordingKey: "error.unauthenticated" },
  /** Wrong email or password, or a closed account. The reply never says which. */
  SIGN_IN_FAILED: { status: 401, retry: "afterCorrection", wordingKey: "error.signInFailed" },
  /** Someone signed in must type their password again before a sensitive change. */
  PASSWORD_REQUIRED: { status: 403, retry: "afterConfirming", wordingKey: "error.passwordRequired" },
  /** Staff must do their second step, at sign-in or again before a sensitive change. */
  SECOND_STEP_REQUIRED: { status: 403, retry: "afterConfirming", wordingKey: "error.secondStepRequired" },
  PROFILE_INCOMPLETE: { status: 403, retry: "afterProfile", wordingKey: "error.profileIncomplete" },
  /** The person has no access to the whole workspace. */
  FORBIDDEN: { status: 403, retry: "never", wordingKey: "error.forbidden" },
  /** The person can see the record but may not do this to it. */
  ACTION_FORBIDDEN: { status: 403, retry: "never", wordingKey: "error.actionForbidden" },
  /** The record is missing, or the person may not know it exists. The two must look identical. */
  NOT_FOUND: { status: 404, retry: "never", wordingKey: "error.notFound" },
  CONFLICT: { status: 409, retry: "afterReload", wordingKey: "error.conflict" },
  PAYLOAD_TOO_LARGE: { status: 413, retry: "afterCorrection", wordingKey: "error.payloadTooLarge" },
  VALIDATION_FAILED: { status: 422, retry: "afterCorrection", wordingKey: "error.validationFailed" },
  /** A wrong, expired, used or replaced code. The reply never says which. */
  CODE_INVALID: { status: 422, retry: "afterCorrection", wordingKey: "error.codeInvalid" },
  RATE_LIMITED: { status: 429, retry: "afterWait", wordingKey: "error.rateLimited" },
  INTERNAL: { status: 500, retry: "now", wordingKey: "error.internal" },
  FEATURE_UNAVAILABLE: { status: 503, retry: "never", wordingKey: "error.featureUnavailable" },
  PROVIDER_UNAVAILABLE: { status: 503, retry: "now", wordingKey: "error.providerUnavailable" },
  TIMEOUT: { status: 504, retry: "now", wordingKey: "error.timeout" },
} as const satisfies Record<string, ErrorDefinition>;

export type ErrorCode = keyof typeof errorDefinitions;

export const errorCodes = Object.keys(errorDefinitions) as ErrorCode[];

/** True when sending the same request again, unchanged, can succeed. */
export function isRetryable(code: ErrorCode): boolean {
  const { retry } = errorDefinitions[code];
  return retry === "now" || retry === "afterWait";
}

/** What is wrong with one field. Sign-in and recovery must never send `ALREADY_USED`. */
export const fieldWordingKeys = {
  REQUIRED: "form.required",
  INVALID_FORMAT: "form.invalidFormat",
  TOO_SHORT: "form.tooShort",
  TOO_LONG: "form.tooLong",
  OUT_OF_RANGE: "form.outOfRange",
  ALREADY_USED: "form.alreadyUsed",
  /** A common password, or one from a data leak. */
  TOO_COMMON: "form.tooCommon",
} as const;

export type FieldErrorCode = keyof typeof fieldWordingKeys;
