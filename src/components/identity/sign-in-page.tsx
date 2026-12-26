"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { signInRequestSchema } from "../../contracts/auth";
import { linkedPagePath } from "../../contracts/routes";
import { viewerResponseSchema, type Viewer } from "../../contracts/viewer";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { PasswordField } from "../controls/password-field";
import { TextField } from "../controls/text-field";
import { CodeStep } from "./code-step";
import { secondStepSetup, useSignInDrafts } from "./drafts";
import { fieldErrorsOf, fieldErrorWording } from "./failure-wording";
import type { Failure } from "./api-client";
import { FormProblem } from "./form-problem";
import { IdentityFrame } from "./identity-frame";
import { withNext } from "./place";
import { setViewer, viewerResource } from "./resource";
import { SecondStepForm } from "./second-step-form";
import { SecondStepSetup } from "./second-step-setup";
import { SignOutButton } from "./sign-out-button";
import { useStore } from "./store";
import { usePlace } from "./use-place";
import { useRequest } from "./use-request";

/** Steps 1 to 3 of signing in. */
export function SignInPage() {
  const t = useTranslations();
  const setup = useStore(secondStepSetup);
  const { locale, next, ...place } = usePlace("signIn", setup !== null && "backupCodes" in setup);
  return (
    <SignInSteps {...place} leave={<SignOutButton>{t("action.signOut")}</SignOutButton>}>
      <p>
        <Link href={withNext(linkedPagePath(locale, "recover"), next)}>{t("identity.recoverLink")}</Link>
      </p>
      <p>
        <Link href={withNext(linkedPagePath(locale, "register"), next)}>{t("identity.registerLink")}</Link>
      </p>
    </SignInSteps>
  );
}

type SignInStepsProps = {
  viewer: Viewer | null;
  failure: Failure | null;
  isLoading: boolean;
  /** How to give up once the password was right. */
  leave: ReactNode;
  /** Shown under the email and password. */
  children?: ReactNode;
};

export function SignInSteps({ viewer, failure, isLoading, leave, children }: SignInStepsProps) {
  const t = useTranslations();
  const locale = useLocale();
  const setup = useStore(useSignInDrafts().secondStepSetup);
  const hasBackupCodes = setup !== null && "backupCodes" in setup;
  const step = viewer?.nextStep;
  const isVerifyingEmail = step === "verifyEmail";
  const isSettingUp = step === "setUpSecondStep" || hasBackupCodes;
  return (
    <IdentityFrame
      title={t(
        isVerifyingEmail
          ? "identity.emailCodeTitle"
          : hasBackupCodes
            ? "identity.backupCodesTitle"
            : isSettingUp
              ? "identity.setUpSecondStepTitle"
              : step === "secondStep"
                ? "identity.secondStepTitle"
                : "identity.signInTitle",
      )}
      {...(isVerifyingEmail && { intro: t("identity.emailCodeIntro") })}
      {...(isSettingUp && !hasBackupCodes && { intro: t("identity.setUpSecondStepIntro") })}
      {...(step === "secondStep" && { intro: t("identity.secondStepIntro") })}
      {...(!viewer && { intro: t("identity.signInIntro") })}
      isLoading={isLoading}
      failure={failure}
      onRetry={() => void viewerResource.load()}
    >
      {!viewer && (
        <>
          <PasswordStep />
          {children}
        </>
      )}
      {isVerifyingEmail && (
        <CodeStep
          request={() => ({ path: "/auth/email-code", body: { language: locale } })}
          confirmPath="/auth/email-code/confirm"
          reply={viewerResponseSchema}
          onConfirmed={({ viewer }) => setViewer(viewer)}
        />
      )}
      {isSettingUp && <SecondStepSetup onDone={setViewer} />}
      {step === "secondStep" && !isSettingUp && <SecondStepForm />}
      {viewer && !hasBackupCodes && leave}
    </IdentityFrame>
  );
}

function PasswordStep() {
  const t = useTranslations();
  const { signInEmail } = useSignInDrafts();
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
