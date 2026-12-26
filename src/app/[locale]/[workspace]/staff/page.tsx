import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { StaffPage } from "../../../../components/staff/staff-page";
import { workspaceSegments } from "../../../../contracts/routes";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => [{ workspace: workspaceSegments.admin }];

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  return { title: t("staff.title") };
}

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  if (workspace !== workspaceSegments.admin) notFound();
  setRequestLocale(locale);
  return <StaffPage />;
}
