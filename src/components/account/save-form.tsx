"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { ConfirmIdentity, needsConfirming } from "../identity/confirm-identity";
import { FormProblem } from "../identity/form-problem";
import type { WriteRequest } from "../identity/use-request";

type SaveFormProps = {
  request: WriteRequest;
  errors: Readonly<Record<string, string>>;
  onSave: () => void;
  /** Sends the refused request again, where that is not the same as saving. */
  onConfirmed?: () => void;
  saveLabel?: string;
  /** Other actions, or a question, after the button. */
  after?: ReactNode;
  /** Keep typed text outside this form. The password question takes its place for a moment. */
  children: ReactNode;
};

/** A form for a sensitive change. It asks for the password or second step when the server does, then saves by itself. */
export function SaveForm({ request, errors, onSave, onConfirmed = onSave, saveLabel, after, children }: SaveFormProps) {
  const t = useTranslations("action");
  const { failure, isPending, waitSeconds } = request;
  if (needsConfirming(failure)) return <ConfirmIdentity request={request} onConfirmed={onConfirmed} />;
  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        {children}
        <div>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {saveLabel ?? t("save")}
          </Button>
        </div>
        {after}
      </Form>
    </>
  );
}
