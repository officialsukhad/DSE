"use client";

import { useTranslations } from "next-intl";
import type { z } from "zod";
import type { legalVersionsSchema } from "../../contracts/identity";
import { Checkbox } from "../controls/checkbox";

type AcceptTermsProps = {
  versions: z.infer<typeof legalVersionsSchema>;
  isAccepted: boolean;
  onChange: (isAccepted: boolean) => void;
};

/** The approved text does not exist yet, so the page says that this is a draft and links to nothing. */
export function AcceptTerms({ versions, isAccepted, onChange }: AcceptTermsProps) {
  const t = useTranslations("identity");
  return (
    <Checkbox
      name="acceptedTerms"
      label={t("acceptTerms")}
      help={t("acceptTermsHelp", versions)}
      isRequired
      isSelected={isAccepted}
      onChange={onChange}
    />
  );
}
