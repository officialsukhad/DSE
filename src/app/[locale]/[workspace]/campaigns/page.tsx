import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { CampaignsPage } from "../../../../components/campaigns/campaigns-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin", "marketing");
export const generateMetadata = titledAs("campaigns");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const own = requireWorkspace(workspace, "admin", "marketing");
  setRequestLocale(locale);
  return <CampaignsPage workspace={own} />;
}
