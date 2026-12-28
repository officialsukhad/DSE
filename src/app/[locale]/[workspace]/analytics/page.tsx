import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { AnalyticsPage } from "../../../../components/figures/analytics-page";
import { SupportReportPage } from "../../../../components/support/support-report";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin", "marketing", "support");
export const generateMetadata = titledAs("analytics");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const own = requireWorkspace(workspace, "admin", "marketing", "support");
  setRequestLocale(locale);
  return own === "support" ? <SupportReportPage /> : <AnalyticsPage workspace={own} />;
}
