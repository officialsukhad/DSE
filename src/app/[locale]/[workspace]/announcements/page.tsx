import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { AnnouncementsPage } from "../../../../components/campaigns/announcements-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor", "admin", "marketing");
export const generateMetadata = titledAs("announcements");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const own = requireWorkspace(workspace, "tutor", "admin", "marketing");
  setRequestLocale(locale);
  return <AnnouncementsPage workspace={own} />;
}
