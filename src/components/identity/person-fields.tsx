"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import type { PersonDraft, PhoneDraft } from "./drafts";
import { phoneRegions } from "./phone";

type PersonFieldsProps = {
  value: PersonDraft;
  onChange: (change: Partial<PersonDraft>) => void;
  /** Asked once. Later sign-ins keep the saved choice. */
  asksNameOrder: boolean;
};

/** Names and phone, as asked at registration and at every sign-in. */
export function PersonFields({ value, onChange, asksNameOrder }: PersonFieldsProps) {
  const t = useTranslations("identity");
  const select = useTranslations("action")("select");
  return (
    <>
      <TextField
        name="firstName"
        label={t("firstName")}
        autoComplete="given-name"
        isRequired
        value={value.firstName}
        onChange={(firstName) => onChange({ firstName })}
      />
      {!value.hasOneName && (
        <TextField
          name="lastName"
          label={t("lastName")}
          autoComplete="family-name"
          isRequired
          value={value.lastName}
          onChange={(lastName) => onChange({ lastName })}
        />
      )}
      <Checkbox
        label={t("oneName")}
        isSelected={value.hasOneName}
        onChange={(hasOneName) => onChange({ hasOneName })}
      />
      {asksNameOrder && !value.hasOneName && (
        <Select
          name="nameOrder"
          label={t("nameOrder")}
          placeholder={select}
          isRequired
          options={[
            { id: "firstNameFirst", label: t("firstNameFirst") },
            { id: "lastNameFirst", label: t("lastNameFirst") },
          ]}
          value={value.nameOrder}
          onChange={(nameOrder) => onChange({ nameOrder: nameOrder as PersonDraft["nameOrder"] })}
        />
      )}
      <PhoneFields value={value} onChange={onChange} autoComplete="tel-national" help={t("phoneHelp")} />
    </>
  );
}

type PhoneFieldsProps = {
  value: PhoneDraft;
  onChange: (change: Partial<PhoneDraft>) => void;
  /** Off for a phone that is not the person's own. */
  autoComplete: "tel-national" | "off";
  help?: string;
};

/** A country and a number. */
export function PhoneFields({ value, onChange, autoComplete, help }: PhoneFieldsProps) {
  const t = useTranslations("identity");
  const select = useTranslations("action")("select");
  const locale = useLocale();
  const regions = useMemo(() => phoneRegions(locale), [locale]);
  return (
    <>
      <Select
        label={t("phoneRegion")}
        placeholder={select}
        isRequired
        options={regions}
        value={value.phoneRegion}
        onChange={(region) => onChange({ phoneRegion: String(region) })}
      />
      <TextField
        name="phone"
        label={t("phone")}
        {...(help && { help })}
        type="tel"
        autoComplete={autoComplete}
        isRequired
        value={value.phoneNumber}
        onChange={(phoneNumber) => onChange({ phoneNumber })}
      />
    </>
  );
}
