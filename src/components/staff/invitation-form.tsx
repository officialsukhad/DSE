"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { inviteStaffRequestSchema, inviteStaffResponseSchema } from "../../contracts/staff";
import { SaveForm } from "../account/save-form";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { invitationDraft } from "../identity/drafts";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { viewerResource } from "../identity/resource";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { AccessFields } from "./access-fields";

type Draft = ReturnType<typeof invitationDraft.get>;

/** Invites someone new, or gives access to an account once the person has seen whose it is. */
export function InvitationForm({ onDone }: { onDone: (message: string) => void }) {
  const t = useTranslations();
  const draft = useStore(invitationDraft);
  const [question, setQuestion] = useState<{ draft: Draft; displayName: string | null } | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  // Any change ends the question, so only what the person was asked about can be confirmed.
  const asked = question?.draft === draft ? question : null;
  const change = (part: Partial<Draft>) => invitationDraft.set({ ...invitationDraft.get(), ...part });

  const save = async (confirmExistingAccount: boolean) => {
    setIsConfirming(confirmExistingAccount);
    const input = { ...draft, email: draft.email.trim(), confirmExistingAccount };
    const parsed = inviteStaffRequestSchema.safeParse(input);
    if (!parsed.success) {
      return setErrors({
        ...fieldErrorWording(t, fieldErrorsOf(parsed.error, input)),
        ...(input.workspaces.length === 0 && { workspaces: t("staff.chooseOne") }),
      });
    }
    setErrors({});
    const result = await request.send({
      method: "POST",
      path: "/admin/staff/invitations",
      body: parsed.data,
      reply: inviteStaffResponseSchema,
      isKeyed: true,
    });
    if (!result) return;
    if (result.ok) {
      const { data } = result;
      if (data.outcome === "needsConfirmation") return setQuestion({ draft, displayName: data.displayName });
      return onDone(t(data.outcome === "invited" ? "staff.invited" : "staff.granted", { email: input.email }));
    }
    const { failure } = result;
    if (failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, failure.fields));
    // Someone who may still grant roles is refused only for their own email.
    if (failure.code === "ACTION_FORBIDDEN" && viewerResource.store.get().data?.viewer?.permissions.includes("role.grant")) {
      request.setFailure(null);
      setErrors({ email: t("staff.ownEmail") });
    }
  };

  return (
    <SaveForm
      request={request}
      errors={errors}
      saveLabel={t("staff.send")}
      onSave={() => void save(false)}
      onConfirmed={() => void save(isConfirming)}
      after={
        <div role="alert">
          {asked && (
            <>
              <p>
                <strong>
                  {asked.displayName
                    ? t("staff.existing", { name: asked.displayName, email: draft.email.trim() })
                    : t("staff.existingUnnamed", { email: draft.email.trim() })}
                </strong>
              </p>
              <p>{t("staff.existingHelp")}</p>
              <Button
                variant="outline"
                isBusy={request.isPending}
                isDisabled={request.waitSeconds > 0}
                onPress={() => void save(true)}
              >
                {t("staff.confirmExisting")}
              </Button>
            </>
          )}
        </div>
      }
    >
      <TextField
        name="email"
        label={t("identity.email")}
        type="email"
        autoComplete="off"
        isRequired
        value={draft.email}
        onChange={(email) => change({ email })}
      />
      <AccessFields value={draft} onChange={change} />
    </SaveForm>
  );
}
