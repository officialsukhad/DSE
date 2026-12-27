import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AnnouncementPage } from "../../../../../../components/campaigns/announcement-page";

type Props = { params: Promise<{ locale: Locale; announcementId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  return { title: t("announcement.title"), robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  const { locale, announcementId } = await params;
  setRequestLocale(locale);
  return <AnnouncementPage announcementId={announcementId} />;
}
