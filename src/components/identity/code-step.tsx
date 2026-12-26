"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, type FormEvent } from "react";
import { codeChallengeSchema } from "../../contracts/identity";
import { viewerResponseSchema } from "../../contracts/viewer";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { TextField } from "../controls/text-field";
import { sentCode, sentNow, type SentCode } from "./drafts";
import { fieldErrorWording } from "./failure-wording";
import { FormProblem } from "./form-problem";
import styles from "./identity.module.css";
import { setViewer } from "./resource";
import { useStore } from "./store";
import { useRequest, useSecondsUntil } from "./use-request";

type CodeStepProps = {
  /** The request that sends a code, or a new one. */
  request: (current: SentCode | null) => { path: `/${string}`; body: unknown };
  confirmPath: `/${string}`;
  /** True where the page must not reveal whether an account exists. The email then says what to do. */
  mayHaveNoCode?: boolean;
  /** Called when there is nothing left to send a code for. */
  onGone?: () => void;
};

/** Sends a code and checks it. Nothing is sent until the person asks, so reloading the page costs no message. */
export function CodeStep({ request, confirmPath, mayHaveNoCode = false, onGone }: CodeStepProps) {
  const t = useTranslations();
  const sent = useStore(sentCode);
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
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
    setCode("");
    setErrors({});
    // The button is now waiting, so focus moves on to the field.
    requestAnimationFrame(() => input.current?.querySelector("input")?.focus());
  };

  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    if (!sent) return;
    if (code.length !== 6) return setErrors({ code: t(code ? "identity.codeLength" : "form.required") });
    setErrors({});
    const result = await confirming.send({
      method: "POST",
      path: confirmPath,
      body: { challengeId: sent.challengeId, code },
      reply: viewerResponseSchema,
    });
    if (!result) return;
    if (result.ok) {
      sentCode.reset();
      return setViewer(result.data.viewer);
    }
    const { failure } = result;
    if (failure.code === "CODE_INVALID") setErrors({ code: t("error.codeInvalid.title") });
    else if (failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, failure.fields));
  };

  const isAtField = confirming.failure?.code === "CODE_INVALID";
  const sendProblem = <FormProblem failure={sending.failure} waitSeconds={sending.waitSeconds} />;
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
      <Form errors={errors} onSubmit={(event) => void confirm(event)}>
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
        <div className={styles.actions}>
          <Button
            type="submit"
            variant="primary"
            isBusy={confirming.isPending}
            isDisabled={confirming.waitSeconds > 0}
          >
            {t("identity.confirmCode")}
          </Button>
          <Button
            variant="outline"
            isBusy={sending.isPending}
            isDisabled={resendSeconds > 0 || sending.waitSeconds > 0}
            onPress={() => void sendCode()}
          >
            {t("identity.sendNewCode")}
          </Button>
        </div>
      </Form>
      {resendSeconds > 0 && <p className={styles.note}>{t("identity.resendWait", { seconds: resendSeconds })}</p>}
      {sendProblem}
    </>
  );
}
