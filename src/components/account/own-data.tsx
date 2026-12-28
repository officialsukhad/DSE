"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { linkedPagePath } from "../../contracts/routes";
import { usePublishedPages } from "../site/published-pages";
import { Section } from "./section";

/** How to ask for a copy, a correction or a deletion. Staff answer by hand, as docs/operations/privacy-and-incidents.md says. */
export function OwnData() {
  const t = useTranslations("account");
  const locale = useLocale();
  const hasPolicy = usePublishedPages().some(({ key }) => key === "privacy");
  return (
    <Section title={t("ownData")}>
      <p>{t("ownDataRights")}</p>
      <p>{t("ownDataKept")}</p>
      <p>
        <Link href={linkedPagePath(locale, "accountData")}>{t("ownDataAsk")}</Link>
      </p>
      {hasPolicy && (
        <p>
          <Link href={linkedPagePath(locale, "policy", { policy: "privacy" })}>{t("ownDataPolicy")}</Link>
        </p>
      )}
    </Section>
  );
}
