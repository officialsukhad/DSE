import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { CataloguePage } from "../../../../components/catalogue/catalogue-page";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  return { title: t("catalogue.title"), description: t("catalogue.intro") };
}

export default async function Page({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale });
  // The address holds what was chosen, and only the browser knows it while this page is built ahead of time.
  return (
    <Suspense>
      <CataloguePage title={t("catalogue.title")} intro={t("catalogue.intro")} />
    </Suspense>
  );
}
