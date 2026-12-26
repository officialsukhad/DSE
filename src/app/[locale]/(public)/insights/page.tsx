import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { InsightsPage } from "../../../../components/site/list-pages";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: "site" });
  return { title: t("articles"), description: t("insightsIntro") };
}

export default async function Page({ params }: Props) {
  setRequestLocale((await params).locale);
  return <InsightsPage />;
}
