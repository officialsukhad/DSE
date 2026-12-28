import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { PeriodPage } from "../../../../../components/figures/period-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; periodKey: string }> };

export const generateMetadata = titledAs("performance");

export default async function Page({ params }: Props) {
  const { locale, workspace, periodKey } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <PeriodPage periodKey={periodKey} />;
}
