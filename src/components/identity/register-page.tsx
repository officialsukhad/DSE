"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import type { z } from "zod";
import { registerRequestSchema, type availabilityResponseSchema } from "../../contracts/auth";
import { codeChallengeSchema } from "../../contracts/identity";
import { currentMarketingWording } from "../../contracts/marketing-wording";
import { linkedPagePath } from "../../contracts/routes";
import { viewerResponseSchema } from "../../contracts/viewer";
import type { Locale } from "../../i18n/locales";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Form } from "../controls/form";
import { TextField } from "../controls/text-field";
import { StateMessage } from "../states/state-message";
import { AcceptTerms } from "./accept-terms";
import { CodeStep } from "./code-step";
import { DataNotice } from "./data-notice";
import { registrationDraft, sentCode, sentNow } from "./drafts";
import { fieldErrorsOf, fieldErrorWording } from "./failure-wording";
import { FormProblem } from "./form-problem";
import { IdentityFrame } from "./identity-frame";
import { NewPasswordField } from "./new-password-field";
import { PersonFields } from "./person-fields";
import { personRequest, phoneErrors } from "./person-request";
import { withNext } from "./place";
import { availabilityResource, setViewer, useResource, viewerResource } from "./resource";
import { useStore } from "./store";
import { usePlace } from "./use-place";
import { useRequest } from "./use-request";

/** Everyone who registers is a Student. The page never asks for a role. */
export function RegisterPage() {
  const t = useTranslations();
  const { locale, next, ...place } = usePlace("signedOut");
  const availability = useResource(availabilityResource);
  const isWaitingForCode = useStore(sentCode) !== null;
  const signInLink = (
    <Link href={withNext(linkedPagePath(locale, "signIn"), next)}>{t("identity.signInLink")}</Link>
  );
  const [hasEnded, setHasEnded] = useState(false);
  const isOpen = availability.data?.registration;
  return (
    <IdentityFrame
      title={t(isWaitingForCode ? "identity.emailCodeTitle" : "identity.registerTitle")}
      {...(!isWaitingForCode && isOpen && { intro: t("identity.registerIntro") })}
      isLoading={place.isLoading || (!availability.data && !availability.failure)}
      failure={place.failure ?? availability.failure}
      onRetry={() => {
        void viewerResource.load();
        void availabilityResource.load();
      }}
    >
      {isWaitingForCode ? (
        <>
          <CodeStep
            request={(current) => ({
              path: "/auth/register/resend",
              body: { challengeId: current?.challengeId },
            })}
            confirmPath="/auth/register/confirm"
            reply={viewerResponseSchema}
            onConfirmed={({ viewer }) => setViewer(viewer)}
            mayHaveNoCode
            lostHelp={
              <p>
                {t("identity.mayBeRegistered")} {signInLink}
              </p>
            }
            onGone={() => {
              setHasEnded(true);
              sentCode.reset();
            }}
          />
          <div>
            <Button
              onPress={() => {
                setHasEnded(false);
                sentCode.reset();
              }}
            >{t("identity.changeEmail")}</Button>
          </div>
        </>
      ) : isOpen ? (
        <>
          <p role="alert">{hasEnded && t("identity.registrationEnded")}</p>
          <RegistrationForm locale={locale} currentTerms={availability.data!.currentTerms} />
          <p>{signInLink}</p>
        </>
      ) : (
        <StateMessage
          kind="unavailable"
          title={t("state.unavailableTitle")}
          message={t("identity.registrationClosed")}
          actions={signInLink}
        />
      )}
    </IdentityFrame>
  );
}

type RegistrationFormProps = Pick<z.infer<typeof availabilityResponseSchema>, "currentTerms"> & { locale: Locale };

function RegistrationForm({ locale, currentTerms }: RegistrationFormProps) {
  const t = useTranslations();
  const draft = useStore(registrationDraft);
  const [password, setPassword] = useState("");
  const [hasAccepted, setHasAccepted] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, setFailure, waitSeconds } = useRequest();
  const change = (part: Partial<typeof draft>) => registrationDraft.set({ ...registrationDraft.get(), ...part });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const input = {
      ...personRequest(draft),
      email: draft.email,
      password,
      acceptedTerms: hasAccepted ? currentTerms : undefined,
      marketingConsent: draft.marketingConsent,
      marketingShown: { wording: currentMarketingWording.registration, language: locale },
      language: locale,
    };
    const parsed = registerRequestSchema.safeParse(input);
    const wrong = parsed.success ? phoneErrors(input.phone) : fieldErrorsOf(parsed.error, input);
    if (!parsed.success || wrong.length > 0) {
      return setErrors({
        ...fieldErrorWording(t, wrong),
        ...(!hasAccepted && { acceptedTerms: t("identity.acceptRequired") }),
      });
    }
    setErrors({});
    const result = await send({
      method: "POST",
      path: "/auth/register",
      body: parsed.data,
      reply: codeChallengeSchema,
      isKeyed: true,
    });
    if (!result) return;
    if (result.ok) return sentCode.set(sentNow(result.data));
    const { code } = result.failure;
    if (code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
    if (code === "FEATURE_UNAVAILABLE") void availabilityResource.load();
    if (code === "CONFLICT") {
      await availabilityResource.load();
      setHasAccepted(false);
      setFailure(null);
      setErrors({ acceptedTerms: t("identity.termsChanged") });
    }
  };

  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form errors={errors} onSubmit={(event) => void submit(event)}>
        <PersonFields value={draft} onChange={change} />
        <TextField
          name="email"
          label={t("identity.email")}
          type="email"
          autoComplete="username"
          isRequired
          value={draft.email}
          onChange={(email) => change({ email })}
        />
        <NewPasswordField name="password" label={t("identity.password")} value={password} onChange={setPassword} />
        <DataNotice required="requiredToRegister" />
        <AcceptTerms versions={currentTerms} isAccepted={hasAccepted} onChange={setHasAccepted} />
        <Checkbox
          label={t("identity.marketing")}
          help={t("identity.marketingUse")}
          isSelected={draft.marketingConsent}
          onChange={(marketingConsent) => change({ marketingConsent })}
        />
        <div>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("identity.registerAction")}
          </Button>
        </div>
      </Form>
    </>
  );
}
