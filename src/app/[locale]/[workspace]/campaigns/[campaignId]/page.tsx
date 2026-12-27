import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { CampaignPage } from "../../../../../components/campaigns/campaign-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; campaignId: string }> };

export const generateMetadata = titledAs("campaigns");

export default async function Page({ params }: Props) {
  const { locale, workspace, campaignId } = await params;
  const own = requireWorkspace(workspace, "admin", "marketing");
  setRequestLocale(locale);
  return <CampaignPage workspace={own} campaignId={campaignId} />;
}
