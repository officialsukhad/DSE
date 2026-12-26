"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { signInRequestSchema } from "../../contracts/auth";
import { linkedPagePath } from "../../contracts/routes";
import { viewerResponseSchema } from "../../contracts/viewer";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { PasswordField } from "../controls/password-field";
import { TextField } from "../controls/text-field";
import { StateMessage } from "../states/state-message";
import { CodeStep } from "./code-step";
import { signInEmail } from "./drafts";
import { fieldErrorsOf, fieldErrorWording } from "./failure-wording";
import { FormProblem } from "./form-problem";
import { IdentityFrame } from "./identity-frame";
import { withNext } from "./place";
import { setViewer, viewerResource } from "./resource";
import { useStore } from "./store";
import { signOutToSignIn, usePlace } from "./use-place";
import { useRequest } from "./use-request";

/** Steps 1 to 3 of signing in. */
export function SignInPage() {
  const t = useTranslations();
  const { locale, next, viewer, failure, isLoading } = usePlace("signIn");
  const isVerifyingEmail = viewer?.nextStep === "verifyEmail";
  return (
    <IdentityFrame
      title={t(isVerifyingEmail ? "identity.emailCodeTitle" : "identity.signInTitle")}
      {...(isVerifyingEmail && { intro: t("identity.emailCodeIntro") })}
      {...(!viewer && { intro: t("identity.signInIntro") })}
      isLoading={isLoading}
      failure={failure}
      onRetry={() => void viewerResource.load()}
    >
      {!viewer && (
        <>
          <PasswordStep />
          <p>
            <Link href={withNext(linkedPagePath(locale, "register"), next)}>{t("identity.registerLink")}</Link>
          </p>
        </>
      )}
      {isVerifyingEmail && (
        <CodeStep
          request={() => ({ path: "/auth/email-code", body: { language: locale } })}
          confirmPath="/auth/email-code/confirm"
        />
      )}
      {viewer && !isVerifyingEmail && (
        // S02.4 builds the staff second step.
        <StateMessage
          kind="unavailable"
          title={t("state.unavailableTitle")}
          message={t("identity.secondStepClosed")}
        />
      )}
      {viewer && (
        <div>
          <Button onPress={() => void signOutToSignIn()}>{t("action.signOut")}</Button>
        </div>
      )}
    </IdentityFrame>
  );
}

function PasswordStep() {
  const t = useTranslations();
  const email = useStore(signInEmail);
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, waitSeconds } = useRequest();
  const passwordField = useRef<HTMLDivElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const input = { email, password };
    const parsed = signInRequestSchema.safeParse(input);
    if (!parsed.success) return setErrors(fieldErrorWording(t, fieldErrorsOf(parsed.error, input)));
    setErrors({});
    const result = await send({
      method: "POST",
      path: "/auth/sign-in",
      body: parsed.data,
      reply: viewerResponseSchema,
    });
    if (!result) return;
    if (result.ok) return setViewer(result.data.viewer);
    if (result.failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
    if (result.failure.code === "SIGN_IN_FAILED") {
      setPassword("");
      passwordField.current?.querySelector("input")?.focus();
    }
  };

  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form errors={errors} onSubmit={(event) => void submit(event)}>
        <TextField
          name="email"
          label={t("identity.email")}
          type="email"
          autoComplete="username"
          isRequired
          value={email}
          onChange={signInEmail.set}
        />
        <div ref={passwordField}>
          <PasswordField
            name="password"
            label={t("identity.password")}
            autoComplete="current-password"
            showLabel={t("identity.showPassword")}
            hideLabel={t("identity.hidePassword")}
            isRequired
            value={password}
            onChange={setPassword}
          />
        </div>
        <div>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("action.signIn")}
          </Button>
        </div>
      </Form>
    </>
  );
}
