"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useId, useState } from "react";
import { accountResponseSchema, type Account } from "../../contracts/account";
import { currentMarketingWording } from "../../contracts/marketing-wording";
import { linkedPagePath } from "../../contracts/routes";
import type { Viewer } from "../../contracts/viewer";
import { Switch } from "../controls/switch";
import { CodeStep } from "../identity/code-step";
import { newEmailDraft, sentCode } from "../identity/drafts";
import { EmailForm } from "../identity/email-form";
import { FocusStart } from "../identity/focus-start";
import { FormProblem } from "../identity/form-problem";
import { StateMessage } from "../states/state-message";
import { IdentityFrame } from "../identity/identity-frame";
import styles from "../identity/identity.module.css";
import { viewerResource } from "../identity/resource";
import { useStore } from "../identity/store";
import { useSignedIn } from "../identity/use-place";
import { useRequest } from "../identity/use-request";
import { PreferencesForm } from "../preferences/preferences-form";
import { shownDate } from "./dates";
import { Editor } from "./editor";
import { OwnData } from "./own-data";
import { ParentContact } from "./parent-contact";
import { PersonEditor } from "./person-editor";
import { Section } from "./section";
import { useOwn } from "./use-own";

/** P30a. Shows only what the signed-in person's own `GET /account` returns. */
export function AccountPage() {
  const t = useTranslations("account");
  const { viewer, failure, isLoading } = useSignedIn();
  if (viewer && !isLoading) return <OwnAccount key={viewer.id} viewer={viewer} />;
  return (
    <IdentityFrame
      title={t("title")}
      isLoading={isLoading}
      failure={failure}
      onRetry={() => void viewerResource.load()}
    >
      {null}
    </IdentityFrame>
  );
}

function OwnAccount({ viewer }: { viewer: Viewer }) {
  const t = useTranslations("account");
  const locale = useLocale();
  const { data: account, failure, reload } = useOwn("/account", accountResponseSchema);
  const all = useTranslations();
  const pages = [
    { page: "accountSecurity", title: t("securityTitle") },
    { page: "accountNotifications", title: all("noticePreferences.title") },
    { page: "accountFeedback", title: all("feedback.title") },
  ] as const;
  return (
    <IdentityFrame
      title={t("title")}
      intro={t("intro")}
      isLoading={!account && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {account && (
        <>
          {viewer.workspaces.length === 0 && (
            <StateMessage kind="empty" title={t("noWorkspaceTitle")} message={t("noWorkspace")} />
          )}
          <PersonEditor account={account} shownName={viewer.displayName ?? ""} onChanged={reload} />
          <EmailEditor email={account.email} onChanged={reload} />
          {viewer.workspaces.includes("student") && (
            <ParentContact contact={account.parentContact} onChanged={reload} />
          )}
          <Consents account={account} onChanged={reload} />
          <PreferencesForm isStudent={viewer.workspaces.includes("student")} />
          <OwnData />
          <ul className={styles.links}>
            {pages.map(({ page, title }) => (
              <li key={page}>
                <Link href={linkedPagePath(locale, page)}>{title}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </IdentityFrame>
  );
}

function EmailEditor({ email, onChanged }: { email: string; onChanged: () => Promise<void> }) {
  const t = useTranslations("account");
  const language = useLocale();
  const newEmail = useStore(newEmailDraft);
  const isWaitingForCode = useStore(sentCode) !== null;
  const request = { path: "/account/email", body: { email: newEmail.trim(), language } } as const;
  return (
    <Editor
      id="email"
      title={t("email")}
      editLabel={t("changeEmail")}
      onOpen={newEmailDraft.reset}
      onClosed={onChanged}
      view={<p>{email}</p>}
    >
      {(close) =>
        isWaitingForCode ? (
          <FocusStart at="text">
            <CodeStep
              request={() => request}
              confirmPath="/account/email/confirm"
              onConfirmed={() => close(t("saved"))}
              mayHaveNoCode
              lostHelp={<p>{t("mayBeSaved")}</p>}
            />
          </FocusStart>
        ) : (
          <EmailForm draft={newEmailDraft} request={request} label={t("newEmail")} />
        )
      }
    </Editor>
  );
}

function Consents({ account, onChanged }: { account: Account; onChanged: () => Promise<void> }) {
  const t = useTranslations("account");
  const locale = useLocale();
  const { acceptedAt, terms, privacy } = account.acceptedTerms;
  const usesId = useId();
  const [chosen, setChosen] = useState<boolean | null>(null);
  const { send, isPending, failure, waitSeconds } = useRequest();

  const change = async (marketingConsent: boolean) => {
    setChosen(marketingConsent);
    const result = await send({
      method: "PUT",
      path: "/account/marketing-consent",
      body: { marketingConsent, marketingShown: { wording: currentMarketingWording.account, language: locale } },
    });
    await onChanged();
    // A lost reply may hide a choice that was saved, so show what the server has. A newer choice stays.
    if (!result?.ok) setChosen((newest) => (newest === marketingConsent ? null : newest));
  };
  return (
    <Section title={t("consents")}>
      <p>{t("acceptedTerms", { terms, privacy, date: shownDate(locale, acceptedAt) })}</p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Switch
        aria-describedby={usesId}
        isSelected={chosen ?? account.marketingConsent}
        isReadOnly={isPending}
        onChange={(isOn) => void change(isOn)}
      >
        {t("marketing")}
      </Switch>
      <p id={usesId} className={styles.note}>
        {t("marketingUse")}
      </p>
    </Section>
  );
}
