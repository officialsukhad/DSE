import { createTranslator } from "next-intl";
import { expect, it } from "vitest";
import { registerRequestSchema } from "../../contracts/auth";
import { errorCodes, isRetryable } from "../../contracts/errors";
import { en } from "../../i18n/messages/en";
import type { Failure } from "./api-client";
import { failureWording, fieldErrorsOf, fieldErrorWording, type Translate } from "./failure-wording";

const t = createTranslator({ locale: "en", messages: en }) as unknown as Translate;

it.each(errorCodes)("%s has wording", (code) => {
  const failure: Failure = {
    code,
    requestId: "req_madeup123",
    retryable: isRetryable(code),
    retryAfterSeconds: null,
    fields: [],
  };
  const { title, message } = failureWording(t, failure);
  // A missing key comes back as its own name.
  expect(title).not.toMatch(/^error\./);
  expect(message).not.toMatch(/^error\./);
});

it("puts each server field error at its field, with its limits", () => {
  expect(
    fieldErrorWording(t, [
      { path: "password", code: "TOO_SHORT", min: 15 },
      { path: "acceptedTerms.terms", code: "REQUIRED" },
      { path: "password", code: "TOO_COMMON" },
    ]),
  ).toEqual({ password: "Enter at least 15 characters", acceptedTerms: "Fill in this field" });
});

it("finds the same field errors before sending", () => {
  const input = {
    firstName: " ",
    lastName: null,
    nameOrder: undefined,
    email: "not an email",
    password: "short",
    phone: "+85200000000",
    acceptedTerms: { terms: "draft-1", privacy: "draft-1" },
    marketingConsent: false,
    language: "en",
  };
  const { error } = registerRequestSchema.safeParse(input);
  expect(fieldErrorsOf(error!, input)).toEqual(
    expect.arrayContaining([
      { path: "firstName", code: "REQUIRED" },
      { path: "nameOrder", code: "REQUIRED" },
      { path: "email", code: "INVALID_FORMAT" },
      { path: "password", code: "TOO_SHORT", min: 15 },
    ]),
  );
});
