"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useState } from "react";
import { accountResponseSchema, changePasswordRequestSchema } from "../../contracts/account";
import { linkedPagePath } from "../../contracts/routes";
import type { Viewer } from "../../contracts/viewer";
import { openEditor, secondStepSetup } from "../identity/drafts";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { IdentityFrame } from "../identity/identity-frame";
import { NewPasswordField } from "../identity/new-password-field";
import { setViewer, viewerResource } from "../identity/resource";
import { SecondStepSetup } from "../identity/second-step-setup";
import { useStore } from "../identity/store";
import { usePlace } from "../identity/use-place";
import { useRequest } from "../identity/use-request";
import { Devices } from "./devices";
import { Editor } from "./editor";
import { SaveForm } from "./save-form";
import { useOwn } from "./use-own";

/** P30a. The password, the staff second step, and where the person is signed in. */
export function SecurityPage() {
  const t = useTranslations("account");
  const { viewer, failure, isLoading } = usePlace("signedIn");
  if (viewer && !isLoading) return <OwnSecurity key={viewer.id} viewer={viewer} />;
  return (
    <IdentityFrame
      title={t("securityTitle")}
      isLoading={isLoading}
      failure={failure}
      onRetry={() => void viewerResource.load()}
    >
      {null}
    </IdentityFrame>
  );
}

function OwnSecurity({ viewer }: { viewer: Viewer }) {
  const t = useTranslations("account");
  const locale = useLocale();
  const { data: account, failure, reload } = useOwn("/account", accountResponseSchema);
  const [passwordChanges, setPasswordChanges] = useState(0);
  // Only staff can have a second step.
  const isStaff = viewer.workspaces.some((workspace) => workspace !== "student");
  const setup = useStore(secondStepSetup);
  // The codes may arrive after the person closed the form. They still have to be seen.
  useEffect(() => {
    if (setup && "backupCodes" in setup) openEditor.set("secondStep");
  }, [setup]);
  return (
    <IdentityFrame
      title={t("securityTitle")}
      intro={t("securityIntro")}
      isLoading={!account && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {account && (
        <>
          <Editor
            id="password"
            title={t("password")}
            editLabel={t("changePassword")}
            view={<p>{t("passwordView")}</p>}
          >
            {(close) => (
              <PasswordForm
                onSaved={() => {
                  close(t("passwordSaved"));
                  setPasswordChanges(passwordChanges + 1);
                }}
              />
            )}
          </Editor>
          {isStaff && (
            <Editor
              id="secondStep"
              title={t("secondStep")}
              editLabel={t(account.secondStepOn ? "replaceSecondStep" : "setUpSecondStep")}
              onClosed={reload}
              view={<p>{t(account.secondStepOn ? "secondStepOn" : "secondStepOff")}</p>}
            >
              {(close) => (
                <>
                  {account.secondStepOn && <p>{t("replaceIntro")}</p>}
                  <SecondStepSetup
                    onDone={(changed) => {
                      setViewer(changed);
                      close(t("saved"));
                    }}
                  />
                </>
              )}
            </Editor>
          )}
          {/* A new password ends the other sessions, so the list is read again. */}
          <Devices key={passwordChanges} />
          <p>
            <Link href={linkedPagePath(locale, "account")}>{t("title")}</Link>
          </p>
        </>
      )}
    </IdentityFrame>
  );
}

function PasswordForm({ onSaved }: { onSaved: () => void }) {
  const t = useTranslations();
  const [newPassword, setNewPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();

  const save = async () => {
    const parsed = changePasswordRequestSchema.safeParse({ newPassword });
    if (!parsed.success) return setErrors(fieldErrorWording(t, fieldErrorsOf(parsed.error, { newPassword })));
    setErrors({});
    const result = await request.send({ method: "PUT", path: "/account/password", body: parsed.data });
    if (result?.ok) return onSaved();
    if (result?.failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
  };

  return (
    <SaveForm request={request} errors={errors} onSave={() => void save()}>
      <NewPasswordField value={newPassword} onChange={setNewPassword} />
    </SaveForm>
  );
}
