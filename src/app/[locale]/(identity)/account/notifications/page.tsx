import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { NoticePreferencesPage } from "../../../../../components/preferences/notice-preferences-page";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  return { title: t("noticePreferences.title"), robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  setRequestLocale((await params).locale);
  return <NoticePreferencesPage />;
}
