import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { SettlementsPage } from "../../../../components/money/settlements-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("finance");
export const generateMetadata = titledAs("settlement");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "finance");
  setRequestLocale(locale);
  return <SettlementsPage />;
}
