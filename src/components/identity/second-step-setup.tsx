"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { confirmSecondStepSetupResponseSchema, secondStepSetupResponseSchema } from "../../contracts/account";
import type { Viewer } from "../../contracts/viewer";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { TextField } from "../controls/text-field";
import { CodeStep } from "./code-step";
import { ConfirmIdentity, needsConfirming } from "./confirm-identity";
import { useSignInDrafts } from "./drafts";
import { FocusStart } from "./focus-start";
import { FormProblem } from "./form-problem";
import styles from "./identity.module.css";
import { useStore } from "./store";
import { useRequest } from "./use-request";

type SecondStepSetupProps = {
  /** Called once the person says that the backup codes are saved. */
  onDone: (viewer: Viewer) => void;
};

/** An emailed code, then the key for the app, then the backup codes. A stolen password is not enough to do this. */
export function SecondStepSetup({ onDone }: SecondStepSetupProps) {
  const locale = useLocale();
  const { secondStepSetup } = useSignInDrafts();
  const setup = useStore(secondStepSetup);
  if (!setup) {
    return (
      <CodeStep
        request={() => ({ path: "/auth/email-code", body: { language: locale } })}
        confirmPath="/account/second-step"
        reply={secondStepSetupResponseSchema}
        onConfirmed={secondStepSetup.set}
      />
    );
  }
  if ("setupKey" in setup) return <AppStep {...setup} />;
  return (
    <BackupCodes
      codes={setup.backupCodes}
      onSaved={() => {
        secondStepSetup.reset();
        onDone(setup.viewer);
      }}
    />
  );
}

function AppStep({ setupKey, accountLabel }: { setupKey: string; accountLabel: string }) {
  const t = useTranslations();
  const { secondStepSetup } = useSignInDrafts();
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const { failure, isPending, waitSeconds } = request;

  const confirm = async () => {
    if (code.length !== 6) return setErrors({ code: t(code ? "identity.codeLength" : "form.required") });
    setErrors({});
    const result = await request.send({
      method: "POST",
      path: "/account/second-step/confirm",
      body: { code },
      reply: confirmSecondStepSetupResponseSchema,
    });
    if (result?.ok) return secondStepSetup.set(result.data);
    if (result?.failure.code === "CODE_INVALID") setErrors({ code: t("identity.secondStepWrong") });
  };

  if (needsConfirming(failure)) return <ConfirmIdentity request={request} onConfirmed={() => void confirm()} />;
  // The name that the app shows beside the code. It is the same in both languages.
  const issuer = encodeURIComponent("DSE Celestial");
  return (
    <FocusStart at="text">
      <ol className={styles.steps}>
        <li>{t("identity.setUpInstall")}</li>
        <li>
          {t("identity.setUpKey")}
          <code className={styles.secret}>{setupKey.match(/.{1,4}/g)!.join(" ")}</code>
          {/* On a phone this opens the authenticator app with the key filled in. */}
          <a href={`otpauth://totp/${issuer}:${encodeURIComponent(accountLabel)}?secret=${setupKey}&issuer=${issuer}`}>{t("identity.setUpOpenApp")}</a>
        </li>
        <li>{t("identity.setUpCode")}</li>
      </ol>
      <FormProblem failure={failure?.code === "CODE_INVALID" ? null : failure} waitSeconds={waitSeconds} />
      <Form
        errors={errors}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void confirm();
        }}
      >
        <TextField
          name="code"
          label={t("identity.appCode")}
          inputMode="numeric"
          autoComplete="one-time-code"
          isRequired
          value={code}
          onChange={(typed) => setCode(typed.normalize("NFKC").replace(/\D/g, "").slice(0, 6))}
        />
        <div>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("identity.confirmCode")}
          </Button>
        </div>
      </Form>
    </FocusStart>
  );
}

function BackupCodes({ codes, onSaved }: { codes: readonly string[]; onSaved: () => void }) {
  const t = useTranslations("identity");
  return (
    <FocusStart at="text">
      <p role="status">{t("backupCodesIntro")}</p>
      <ul className={styles.codes}>
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ul>
      <div>
        <Button variant="primary" onPress={onSaved}>
          {t("backupCodesSaved")}
        </Button>
      </div>
    </FocusStart>
  );
}
