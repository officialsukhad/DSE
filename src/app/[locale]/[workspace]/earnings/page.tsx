import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { EarningsPage, MyEarningsPage } from "../../../../components/money/earnings-pages";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor", "finance");
export const generateMetadata = titledAs("earnings");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const own = requireWorkspace(workspace, "tutor", "finance");
  setRequestLocale(locale);
  return own === "tutor" ? <MyEarningsPage /> : <EarningsPage />;
}
