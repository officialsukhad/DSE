"use client";

import { useTranslations } from "next-intl";
import { PasswordField } from "../controls/password-field";

type NewPasswordFieldProps = {
  value: string;
  onChange: (value: string) => void;
  name?: string;
  label?: string;
};

/** For choosing a password. The help says what the server accepts. */
export function NewPasswordField({ name = "newPassword", label, ...props }: NewPasswordFieldProps) {
  const t = useTranslations("identity");
  return (
    <PasswordField
      {...props}
      name={name}
      label={label ?? t("newPassword")}
      help={t("newPasswordHelp")}
      autoComplete="new-password"
      showLabel={t("showPassword")}
      hideLabel={t("hidePassword")}
      isRequired
    />
  );
}
