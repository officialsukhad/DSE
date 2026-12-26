"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { linkedPagePath } from "../../contracts/routes";
import { Button } from "../controls/button";
import { StateMessage } from "../states/state-message";
import { CodeStep } from "./code-step";
import { recoveryEmail, sentCode } from "./drafts";
import { EmailForm } from "./email-form";
import { IdentityFrame } from "./identity-frame";
import { withNext } from "./place";
import { availabilityResource, setViewer, useResource, viewerResource } from "./resource";
import { useStore } from "./store";
import { usePlace } from "./use-place";

/** Sets a forgotten password, or the first one of an invited person. It never says whether an account exists. */
export function RecoverPage() {
  const t = useTranslations();
  const { locale, next, ...place } = usePlace("signedOut");
  const availability = useResource(availabilityResource);
  const isWaitingForCode = useStore(sentCode) !== null;
  const email = useStore(recoveryEmail);
  const [isDone, setIsDone] = useState(false);
  const isOpen = availability.data?.recovery;
  const signInHref = withNext(linkedPagePath(locale, "signIn"), next);
  const request = { path: "/auth/recovery", body: { email: email.trim(), language: locale } } as const;
  return (
    <IdentityFrame
      title={t(isDone ? "identity.recoverDoneTitle" : isWaitingForCode ? "identity.emailCodeTitle" : "identity.recoverTitle")}
      {...(isOpen && !isWaitingForCode && !isDone && { intro: t("identity.recoverIntro") })}
      isLoading={place.isLoading || (!availability.data && !availability.failure)}
      failure={place.failure ?? availability.failure}
      onRetry={() => {
        void viewerResource.load();
        void availabilityResource.load();
      }}
    >
      {isDone ? (
        <>
          <p>{t("identity.recoverDone")}</p>
          <p>
            <Link href={signInHref}>{t("action.signIn")}</Link>
          </p>
        </>
      ) : !isOpen ? (
        <StateMessage
          kind="unavailable"
          title={t("state.unavailableTitle")}
          message={t("identity.recoveryClosed")}
          actions={<Link href={signInHref}>{t("action.signIn")}</Link>}
        />
      ) : isWaitingForCode ? (
        <>
          <CodeStep
            request={() => request}
            confirmPath="/auth/recovery/confirm"
            onConfirmed={() => {
              setIsDone(true);
              // Every session has ended, also one that another tab started.
              setViewer(null);
            }}
            asksNewPassword
            mayHaveNoCode
            lostHelp={
              <p>
                {t("identity.mayBeRecovered")} <Link href={signInHref}>{t("action.signIn")}</Link>
              </p>
            }
          />
          <div>
            <Button onPress={() => sentCode.reset()}>{t("identity.otherEmail")}</Button>
          </div>
        </>
      ) : (
        <>
          <EmailForm draft={recoveryEmail} request={request} label={t("identity.email")} />
          <p>{t("identity.recoverNoEmail")}</p>
          <p>
            <Link href={signInHref}>{t("identity.backToSignIn")}</Link>
          </p>
        </>
      )}
    </IdentityFrame>
  );
}
