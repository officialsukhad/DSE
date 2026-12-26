"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { PasswordField } from "../controls/password-field";
import type { Failure } from "./api-client";
import { FocusStart } from "./focus-start";
import { FormProblem } from "./form-problem";
import { SecondStepForm } from "./second-step-form";
import { useRequest, type WriteRequest } from "./use-request";

/** The server asks again before a sensitive change, once the last time is 10 minutes ago. */
export const needsConfirming = (failure: Failure | null) =>
  failure?.code === "PASSWORD_REQUIRED" || failure?.code === "SECOND_STEP_REQUIRED";

type ConfirmIdentityProps = {
  /** The request that was refused. */
  request: WriteRequest;
  /** Sends the refused request again. The server may then ask for the second step too. */
  onConfirmed: () => void;
};

/** Takes the place of a form while the server wants to know that it is still the same person. */
export function ConfirmIdentity({ request, onConfirmed }: ConfirmIdentityProps) {
  const t = useTranslations();
  const isPassword = request.failure?.code === "PASSWORD_REQUIRED";
  const wording = isPassword ? "error.passwordRequired" : "error.secondStepRequired";

  const proceed = () => {
    request.setFailure(null);
    onConfirmed();
  };
  return (
    <FocusStart key={wording} at="field">
      <div role="status">
        <strong>{t(`${wording}.title`)}</strong>
        <p>{t(`${wording}.message`)}</p>
      </div>
      {isPassword ? <PasswordForm onConfirmed={proceed} /> : <SecondStepForm onConfirmed={proceed} />}
      <div>
        <Button onPress={() => request.setFailure(null)}>{t("action.back")}</Button>
      </div>
    </FocusStart>
  );
}

function PasswordForm({ onConfirmed }: { onConfirmed: () => void }) {
  const t = useTranslations();
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, waitSeconds } = useRequest();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password) return setErrors({ password: t("form.required") });
    setErrors({});
    const result = await send({ method: "POST", path: "/account/confirm-password", body: { password } });
    if (result?.ok) return onConfirmed();
    if (result?.failure.code !== "SIGN_IN_FAILED") return;
    setPassword("");
    setErrors({ password: t("error.passwordIncorrect.title") });
  };

  return (
    <>
      <FormProblem failure={failure?.code === "SIGN_IN_FAILED" ? null : failure} waitSeconds={waitSeconds} />
      <Form errors={errors} onSubmit={(event) => void submit(event)}>
        <PasswordField
          name="password"
          label={t("identity.currentPassword")}
          autoComplete="current-password"
          showLabel={t("identity.showPassword")}
          hideLabel={t("identity.hidePassword")}
          isRequired
          value={password}
          onChange={setPassword}
        />
        <div>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("identity.continue")}
          </Button>
        </div>
      </Form>
    </>
  );
}
