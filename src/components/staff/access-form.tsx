"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { setStaffWorkspacesRequestSchema, staffMemberSchema, type StaffMember } from "../../contracts/staff";
import { SaveForm } from "../account/save-form";
import { Button } from "../controls/button";
import { accessDraft } from "../identity/drafts";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { AccessFields } from "./access-fields";

type AccessFormProps = { member: StaffMember; onDone: (message: string) => void };

/** Changes or removes one person's staff access. It never touches a Student workspace. */
export function AccessForm({ member, onDone }: AccessFormProps) {
  const t = useTranslations();
  const draft = useStore(accessDraft);
  const [isRemoving, setIsRemoving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();

  const save = async (isRemoval: boolean) => {
    setIsRemoving(isRemoval);
    const input = { workspaces: isRemoval ? [] : draft.workspaces, version: member.version, reason: draft.reason };
    const parsed = setStaffWorkspacesRequestSchema.safeParse(input);
    const wrong = {
      ...(!parsed.success && fieldErrorWording(t, fieldErrorsOf(parsed.error, input))),
      ...(!isRemoval && input.workspaces.length === 0 && { workspaces: t("staff.chooseOneOrRemove") }),
    };
    setErrors(wrong);
    if (!parsed.success || Object.keys(wrong).length > 0) return;
    const result = await request.send({
      method: "PUT",
      path: `/admin/staff/${encodeURIComponent(member.id)}/workspaces`,
      body: parsed.data,
      reply: staffMemberSchema,
    });
    if (!result) return;
    if (result.ok) return onDone(t(isRemoval ? "staff.removed" : "staff.changed"));
    const { code } = result.failure;
    if (code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
    // Closing reads the list again, so the next try starts from what is true now.
    if (code === "CONFLICT" || code === "NOT_FOUND") onDone(t("staff.changedMeanwhile"));
  };

  return (
    <SaveForm
      request={request}
      errors={errors}
      onSave={() => void save(false)}
      onConfirmed={() => void save(isRemoving)}
      after={
        <div>
          <Button
            variant="outline"
            isBusy={request.isPending}
            isDisabled={request.waitSeconds > 0}
            onPress={() => void save(true)}
          >
            {t("staff.removeAll")}
          </Button>
        </div>
      }
    >
      <AccessFields value={draft} onChange={(part) => accessDraft.set({ ...accessDraft.get(), ...part })} />
    </SaveForm>
  );
}
