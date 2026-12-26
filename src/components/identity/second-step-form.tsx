"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { secondStepRequestSchema } from "../../contracts/auth";
import { viewerResponseSchema } from "../../contracts/viewer";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { TextField } from "../controls/text-field";
import { FormProblem } from "./form-problem";
import { setViewer } from "./resource";
import { useRequest } from "./use-request";

/** An authenticator or backup code, at sign-in or before a sensitive change. */
export function SecondStepForm({ onConfirmed }: { onConfirmed?: () => void }) {
  const t = useTranslations();
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, waitSeconds } = useRequest();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // Authenticator apps show a space in the middle, and Chinese keyboards can type wide digits.
    const parsed = secondStepRequestSchema.safeParse({ code: code.normalize("NFKC").replace(/\s/g, "") });
    if (!parsed.success) return setErrors({ code: t(code ? "identity.codeLength" : "form.required") });
    setErrors({});
    const result = await send({
      method: "POST",
      path: "/auth/second-step",
      body: parsed.data,
      reply: viewerResponseSchema,
    });
    if (!result) return;
    if (result.ok) {
      setViewer(result.data.viewer);
      return onConfirmed?.();
    }
    if (result.failure.code !== "CODE_INVALID") return;
    setCode("");
    setErrors({ code: t("identity.secondStepWrong") });
  };

  return (
    <>
      <FormProblem failure={failure?.code === "CODE_INVALID" ? null : failure} waitSeconds={waitSeconds} />
      <Form errors={errors} onSubmit={(event) => void submit(event)}>
        <TextField
          name="code"
          label={t("identity.secondStepCode")}
          help={t("identity.secondStepHelp")}
          autoComplete="one-time-code"
          isRequired
          value={code}
          onChange={setCode}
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
