"use client";

import { useLocale, useTranslations } from "next-intl";
import type { z } from "zod";
import type { legalVersionsSchema } from "../../contracts/identity";
import { linkedPagePath } from "../../contracts/routes";
import { Checkbox } from "../controls/checkbox";
import styles from "./identity.module.css";

type AcceptTermsProps = {
  versions: z.infer<typeof legalVersionsSchema>;
  isAccepted: boolean;
  onChange: (isAccepted: boolean) => void;
};

/** A published version is a number. Until then there is no page to link to, only a draft. */
const isDraft = (version: string) => version.startsWith("draft");

export function AcceptTerms({ versions, isAccepted, onChange }: AcceptTermsProps) {
  const t = useTranslations("identity");
  const locale = useLocale();
  const documents = (["terms", "privacy"] as const).map((policy) => {
    const version = versions[policy];
    const words = { document: t(`legalName.${policy}`), version };
    return (
      <span key={policy} className={styles.legal}>
        {isDraft(version) ? (
          t("legalDraft", words)
        ) : (
          // A new tab, so that nothing typed in the form is lost.
          <a href={linkedPagePath(locale, "policy", { policy })} target="_blank" rel="noopener">
            {t("legalLink", words)}
          </a>
        )}
      </span>
    );
  });
  return (
    <Checkbox
      name="acceptedTerms"
      label={t("acceptTerms")}
      help={documents}
      isRequired
      isSelected={isAccepted}
      onChange={onChange}
    />
  );
}
