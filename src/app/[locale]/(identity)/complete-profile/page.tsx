import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CompleteProfilePage } from "../../../../components/identity/complete-profile-page";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  return { title: t("action.completeProfile"), robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  setRequestLocale((await params).locale);
  return <CompleteProfilePage />;
}
