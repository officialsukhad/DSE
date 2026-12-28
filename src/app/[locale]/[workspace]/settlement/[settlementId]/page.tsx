import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { SettlementPage } from "../../../../../components/money/settlement-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; settlementId: string }> };

export const generateMetadata = titledAs("settlement");

export default async function Page({ params }: Props) {
  const { locale, workspace, settlementId } = await params;
  requireWorkspace(workspace, "finance");
  setRequestLocale(locale);
  return <SettlementPage settlementId={settlementId} />;
}
