import type { Metadata } from "next";
import { NextIntlClientProvider, type Locale } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { StatusPage } from "../../../../components/system/status-page";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: "systemStatus" });
  return { title: t("title"), description: t("intro") };
}

export default async function Page({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { a11y, action, error, maintenance, state, systemStatus } = await getMessages({ locale });
  return (
    <NextIntlClientProvider messages={{ a11y, action, error, maintenance, state, systemStatus }}>
      <StatusPage />
    </NextIntlClientProvider>
  );
}
