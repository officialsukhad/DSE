import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { RegisterPage } from "../../../../components/identity/register-page";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  return { title: t("identity.registerTitle"), robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  setRequestLocale((await params).locale);
  return <RegisterPage />;
}
