"use client";

import { useTranslations } from "next-intl";
import { staffWorkspaces, type StaffWorkspace } from "../../contracts/staff";
import { CheckboxGroup } from "../controls/checkbox-group";
import { TextField } from "../controls/text-field";

type Access = { workspaces: StaffWorkspace[]; reason: string };
type AccessFieldsProps = { value: Access; onChange: (part: Partial<Access>) => void };

/** Which workspaces, and why. The reason is kept with the change. */
export function AccessFields({ value, onChange }: AccessFieldsProps) {
  const t = useTranslations();
  return (
    <>
      <CheckboxGroup
        name="workspaces"
        label={t("staff.workspaces")}
        options={staffWorkspaces.map((id) => ({ id, label: t(`workspace.${id}`) }))}
        value={value.workspaces}
        onChange={(chosen) => onChange({ workspaces: staffWorkspaces.filter((workspace) => chosen.includes(workspace)) })}
      />
      <TextField
        name="reason"
        label={t("staff.reason")}
        help={t("staff.reasonHelp")}
        autoComplete="off"
        isRequired
        rows={2}
        value={value.reason}
        onChange={(reason) => onChange({ reason })}
      />
    </>
  );
}
