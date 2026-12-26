"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { z } from "zod";
import { detailsRequestSchema, detailsResponseSchema } from "../../contracts/account";
import type { legalVersionsSchema } from "../../contracts/identity";
import { viewerResponseSchema, type SignInStep, type Viewer } from "../../contracts/viewer";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { AcceptTerms } from "./accept-terms";
import type { Failure } from "./api-client";
import { useSignInDrafts, type PersonDraft } from "./drafts";
import { fieldErrorsOf, fieldErrorWording } from "./failure-wording";
import { FormProblem } from "./form-problem";
import { IdentityFrame } from "./identity-frame";
import styles from "./identity.module.css";
import { PersonFields } from "./person-fields";
import { personRequest, phoneErrors } from "./person-request";
import { availabilityResource, setViewer, useResource, viewerResource } from "./resource";
import { SignOutButton } from "./sign-out-button";
import { useStore } from "./store";
import { usePlace } from "./use-place";
import { useRequest } from "./use-request";

const stepWording = {
  acceptTerms: { title: "identity.termsTitle", intro: "identity.termsIntro" },
  confirmDetails: { title: "identity.detailsTitle", intro: "identity.detailsIntro" },
} as const satisfies Partial<Record<SignInStep, { title: string; intro: string }>>;

const hasWording = (step: SignInStep | null | undefined): step is keyof typeof stepWording =>
  step != null && step in stepWording;

/** Steps 4 and 5 of signing in. */
export function CompleteProfilePage() {
  const t = useTranslations("action");
  const { viewer, failure, isLoading } = usePlace("completeProfile");
  return (
    <ProfileSteps
      viewer={viewer}
      failure={failure}
      isLoading={isLoading}
      leave={<SignOutButton>{t("signOut")}</SignOutButton>}
    />
  );
}

type ProfileStepsProps = {
  viewer: Viewer | null;
  failure: Failure | null;
  isLoading: boolean;
  /** How to give up. */
  leave: ReactNode;
};

export function ProfileSteps({ viewer, failure, isLoading, leave }: ProfileStepsProps) {
  const t = useTranslations();
  const availability = useResource(availabilityResource);
  const step = hasWording(viewer?.nextStep) ? viewer.nextStep : null;
  return (
    <IdentityFrame
      title={t(step ? stepWording[step].title : "action.completeProfile")}
      {...(step && { intro: t(stepWording[step].intro) })}
      isLoading={isLoading || (!availability.data && !availability.failure)}
      failure={failure ?? availability.failure}
      onRetry={() => {
        void viewerResource.load();
        void availabilityResource.load();
      }}
    >
      {step === "acceptTerms" && availability.data && <TermsStep currentTerms={availability.data.currentTerms} />}
      {step === "confirmDetails" && viewer && <DetailsStep asksNameOrder={!viewer.profileComplete} />}
      {leave}
    </IdentityFrame>
  );
}

function TermsStep({ currentTerms }: { currentTerms: z.infer<typeof legalVersionsSchema> }) {
  const t = useTranslations();
  const shown = `${currentTerms.terms} ${currentTerms.privacy}`;
  // Which versions the box was ticked for, so that a tick never counts for newer ones.
  const [accepted, setAccepted] = useState<string | null>(null);
  const hasAccepted = accepted === shown;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, setFailure, waitSeconds } = useRequest();
  // They may have been read before this step, and replaced since.
  useEffect(() => void availabilityResource.load(), []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!hasAccepted) return setErrors({ acceptedTerms: t("identity.acceptRequired") });
    setErrors({});
    const result = await send({
      method: "POST",
      path: "/account/terms",
      body: currentTerms,
      reply: viewerResponseSchema,
    });
    if (result?.ok) return setViewer(result.data.viewer);
    if (result?.failure.code !== "CONFLICT") return;
    await availabilityResource.load();
    setAccepted(null);
    setFailure(null);
    setErrors({ acceptedTerms: t("identity.termsChanged") });
  };

  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form errors={errors} onSubmit={(event) => void submit(event)}>
        <AcceptTerms versions={currentTerms} isAccepted={hasAccepted} onChange={(isAccepted) => setAccepted(isAccepted ? shown : null)} />
        <div>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("identity.continue")}
          </Button>
        </div>
      </Form>
    </>
  );
}

type Difference = { draft: PersonDraft; fields: ("firstName" | "lastName" | "phone")[] };

function DetailsStep({ asksNameOrder }: { asksNameOrder: boolean }) {
  const t = useTranslations();
  const locale = useLocale();
  const { detailsDraft } = useSignInDrafts();
  const draft = useStore(detailsDraft);
  const [difference, setDifference] = useState<Difference | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, waitSeconds } = useRequest();
  // A correction ends the question, so only what the person was asked about can be confirmed.
  const asked = difference?.draft === draft ? difference : null;

  const save = async (confirmChanges: boolean) => {
    const { nameOrder, ...details } = personRequest(draft);
    const input = { ...details, ...(asksNameOrder && { nameOrder }), confirmChanges };
    const parsed = detailsRequestSchema.safeParse(input);
    const wrong = parsed.success ? phoneErrors(input.phone) : fieldErrorsOf(parsed.error, input);
    if (asksNameOrder && !nameOrder) wrong.push({ path: "nameOrder", code: "REQUIRED" });
    if (!parsed.success || wrong.length > 0) return setErrors(fieldErrorWording(t, wrong));
    setErrors({});
    const result = await send({
      method: "PUT",
      path: "/account/details",
      body: parsed.data,
      reply: detailsResponseSchema,
    });
    if (!result) return;
    if (!result.ok) {
      if (result.failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
    } else if (result.data.outcome === "saved") {
      setViewer(result.data.viewer);
    } else {
      setDifference({ draft, fields: result.data.differentFields });
    }
  };

  const mustConfirmPassword = failure?.code === "PASSWORD_REQUIRED" || failure?.code === "SECOND_STEP_REQUIRED";
  return (
    <>
      <FormProblem
        failure={failure}
        waitSeconds={waitSeconds}
        action={
          mustConfirmPassword && (
            <SignOutButton variant="outline">{t("identity.signInAgain")}</SignOutButton>
          )
        }
      />
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          void save(false);
        }}
      >
        <PersonFields
          value={draft}
          onChange={(part) => detailsDraft.set({ ...detailsDraft.get(), ...part })}
          asksNameOrder={asksNameOrder}
        />
        <div role="alert">
          {asked && (
            <>
              <p>
                <strong>
                  {t("identity.detailsDiffer", {
                    fields: new Intl.ListFormat(locale).format(asked.fields.map((field) => t(`identity.${field}`))),
                  })}
                </strong>
              </p>
              <p>{t("identity.detailsDifferHelp")}</p>
            </>
          )}
        </div>
        <div className={styles.actions}>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("identity.continue")}
          </Button>
          {asked && (
            <Button variant="outline" isDisabled={isPending || waitSeconds > 0} onPress={() => void save(true)}>
              {t("identity.saveChanges")}
            </Button>
          )}
        </div>
      </Form>
    </>
  );
}
