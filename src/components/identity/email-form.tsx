"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { changeEmailRequestSchema } from "../../contracts/account";
import { codeChallengeSchema } from "../../contracts/identity";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { TextField } from "../controls/text-field";
import { ConfirmIdentity, needsConfirming } from "./confirm-identity";
import { sentCode, sentNow } from "./drafts";
import { fieldErrorsOf, fieldErrorWording } from "./failure-wording";
import { FormProblem } from "./form-problem";
import { useStore, type Store } from "./store";
import { useRequest } from "./use-request";

const typedSchema = changeEmailRequestSchema.pick({ email: true });

type EmailFormProps = {
  draft: Store<string>;
  /** Sends a code to the email in the draft. */
  request: { path: `/${string}`; body: unknown };
  label: string;
};

/** Asks for one email and sends it a code. */
export function EmailForm({ draft, request, label }: EmailFormProps) {
  const t = useTranslations();
  const email = useStore(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const sending = useRequest();
  const { failure, isPending, waitSeconds } = sending;

  const submit = async () => {
    const parsed = typedSchema.safeParse({ email });
    if (!parsed.success) return setErrors(fieldErrorWording(t, fieldErrorsOf(parsed.error, { email })));
    setErrors({});
    const result = await sending.send({ method: "POST", ...request, reply: codeChallengeSchema, isKeyed: true });
    if (result?.ok) return sentCode.set(sentNow(result.data));
    if (result?.failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
  };

  if (needsConfirming(failure)) return <ConfirmIdentity request={sending} onConfirmed={() => void submit()} />;
  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form
        errors={errors}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void submit();
        }}
      >
        <TextField
          name="email"
          label={label}
          type="email"
          autoComplete="email"
          isRequired
          value={email}
          onChange={draft.set}
        />
        <div>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("identity.sendCode")}
          </Button>
        </div>
      </Form>
    </>
  );
}
