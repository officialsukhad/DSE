import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ReportsPage } from "../../../../components/money/reports-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("finance");
export const generateMetadata = titledAs("reports");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "finance");
  setRequestLocale(locale);
  return <ReportsPage />;
}
