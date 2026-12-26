"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import type { z } from "zod";
import { changePasswordRequestSchema } from "../../contracts/account";
import { codeChallengeSchema } from "../../contracts/identity";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { TextField } from "../controls/text-field";
import { ConfirmIdentity, needsConfirming } from "./confirm-identity";
import { sentNow, useSignInDrafts, type SentCode } from "./drafts";
import { fieldErrorsOf, fieldErrorWording } from "./failure-wording";
import { FormProblem } from "./form-problem";
import styles from "./identity.module.css";
import { NewPasswordField } from "./new-password-field";
import { useStore } from "./store";
import { mayHaveWorked, useRequest, useSecondsUntil } from "./use-request";

/** The server allows a new code after a minute. */
const shortWaitSeconds = 60;

type CodeStepProps<T> = {
  /** The request that sends a code, or a new one. */
  request: (current: SentCode | null) => { path: `/${string}`; body: unknown };
  confirmPath: `/${string}`;
  /** Leave out when confirming answers with no body. */
  reply?: z.ZodType<T>;
  onConfirmed: (data: T) => void;
  /** Recovery sets a new password with the code. */
  asksNewPassword?: boolean;
  /** True where the page must not reveal whether an account exists. The email then says what to do. */
  mayHaveNoCode?: boolean;
  /** Called when there is nothing left to send a code for. */
  onGone?: () => void;
  /** Shown once a reply may have been lost, where the server cannot tell this browser that the code worked. */
  lostHelp?: ReactNode;
};

/** Sends a code and checks it. Nothing is sent until the person asks, so reloading the page costs no message. */
export function CodeStep<T = undefined>({
  request,
  confirmPath,
  reply,
  onConfirmed,
  asksNewPassword = false,
  mayHaveNoCode = false,
  onGone,
  lostHelp,
}: CodeStepProps<T>) {
  const t = useTranslations();
  const { sentCode } = useSignInDrafts();
  const sent = useStore(sentCode);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [mayBeDone, setMayBeDone] = useState(false);
  const sending = useRequest();
  const confirming = useRequest();
  const input = useRef<HTMLDivElement>(null);
  const resendSeconds = useSecondsUntil(sent?.resendAt ?? 0);
  const lastsSeconds = useSecondsUntil(sent?.expiresAt ?? 0);

  const sendCode = async () => {
    confirming.setFailure(null);
    const result = await sending.send({ method: "POST", ...request(sent), reply: codeChallengeSchema, isKeyed: true });
    if (result && !result.ok && result.failure.code === "NOT_FOUND") onGone?.();
    if (!result?.ok) return;
    sentCode.set(sentNow(result.data));
    setMayBeDone(false);
    setCode("");
    setErrors({});
    // The button is now waiting, so focus moves on to the field.
    requestAnimationFrame(() => input.current?.querySelector("input")?.focus());
  };

  const confirm = async () => {
    if (!sent) return;
    const password = changePasswordRequestSchema.safeParse({ newPassword });
    const wrong = {
      ...(code.length !== 6 && { code: t(code ? "identity.codeLength" : "form.required") }),
      ...(asksNewPassword &&
        !password.success &&
        fieldErrorWording(t, fieldErrorsOf(password.error, { newPassword }))),
    };
    setErrors(wrong);
    if (Object.keys(wrong).length > 0) return;
    const result = await confirming.send<T>({
      method: "POST",
      path: confirmPath,
      body: { challengeId: sent.challengeId, code, ...(asksNewPassword && { newPassword }) },
      ...(reply && { reply }),
    });
    if (!result) return;
    if (result.ok) {
      sentCode.reset();
      return onConfirmed(result.data);
    }
    const { failure } = result;
    if (mayHaveWorked(failure)) setMayBeDone(true);
    if (failure.code === "CODE_INVALID") setErrors({ code: t("error.codeInvalid.title") });
    else if (failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, failure.fields));
  };

  const isAtField = confirming.failure?.code === "CODE_INVALID";
  // A code went out less than a minute ago, perhaps to a number that was corrected since. Nobody did anything wrong.
  const isShortWait =
    sending.failure?.code === "RATE_LIMITED" && (sending.failure.retryAfterSeconds ?? Infinity) <= shortWaitSeconds;
  const waitSeconds = Math.max(resendSeconds, isShortWait ? sending.waitSeconds : 0);
  const sendProblem = (
    <>
      <FormProblem failure={isShortWait ? null : sending.failure} waitSeconds={sending.waitSeconds} />
      <p role="status">{isShortWait && waitSeconds > 0 && t("identity.shortWait")}</p>
      {waitSeconds > 0 && <p className={styles.note}>{t("identity.resendWait", { seconds: waitSeconds })}</p>}
    </>
  );
  // Changes to an account may need the password again. Trying again then goes on by itself.
  if (needsConfirming(sending.failure)) {
    return <ConfirmIdentity request={sending} onConfirmed={() => void sendCode()} />;
  }
  if (needsConfirming(confirming.failure)) {
    return <ConfirmIdentity request={confirming} onConfirmed={() => void confirm()} />;
  }
  if (!sent) {
    return (
      <>
        {sendProblem}
        <div>
          <Button
            variant="primary"
            isBusy={sending.isPending}
            isDisabled={sending.waitSeconds > 0}
            onPress={() => void sendCode()}
          >
            {t("identity.sendCode")}
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <div>
        <p role="status">
          {t(mayHaveNoCode ? "identity.codeSentIfPossible" : "identity.codeSent", { destination: sent.destination })}
        </p>
        <p className={styles.note}>
          {lastsSeconds > 0
            ? t("identity.codeLasts", { minutes: Math.ceil(lastsSeconds / 60) })
            : t("identity.codeExpired")}
        </p>
      </div>
      <FormProblem failure={isAtField ? null : confirming.failure} waitSeconds={confirming.waitSeconds} />
      <div role="status">{mayBeDone && lostHelp}</div>
      <Form
        errors={errors}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void confirm();
        }}
      >
        <div ref={input}>
          <TextField
            name="code"
            label={t("identity.code")}
            inputMode="numeric"
            autoComplete="one-time-code"
            isRequired
            value={code}
            // Pasted codes often have spaces, and Chinese keyboards can type wide digits.
            onChange={(typed) => setCode(typed.normalize("NFKC").replace(/\D/g, "").slice(0, 6))}
          />
        </div>
        {asksNewPassword && <NewPasswordField value={newPassword} onChange={setNewPassword} />}
        <div className={styles.actions}>
          <Button
            type="submit"
            variant="primary"
            isBusy={confirming.isPending}
            isDisabled={confirming.waitSeconds > 0}
          >
            {t(asksNewPassword ? "identity.savePassword" : "identity.confirmCode")}
          </Button>
          <Button
            variant="outline"
            isBusy={sending.isPending}
            isDisabled={waitSeconds > 0 || sending.waitSeconds > 0}
            onPress={() => void sendCode()}
          >
            {t("identity.sendNewCode")}
          </Button>
        </div>
      </Form>
      {sendProblem}
    </>
  );
}
