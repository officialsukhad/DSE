import { useTranslations, type Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { use } from "react";

/** Placeholder. S03 builds the home page. */
export default function HomePage({ params }: { params: Promise<{ locale: Locale }> }) {
  setRequestLocale(use(params).locale);
  const t = useTranslations("brand");
  return (
    <>
      <h1>{t("name")}</h1>
      <p>{t("tagline")}</p>
    </>
  );
}
