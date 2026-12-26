import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HelpPage } from "../../../../components/site/list-pages";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: "site" });
  return { title: t("helpTitle"), description: t("helpIntro") };
}

export default async function Page({ params }: Props) {
  setRequestLocale((await params).locale);
  return <HelpPage />;
}
