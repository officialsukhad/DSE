import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { DisputesPage } from "../../../../components/money/disputes-pages";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("finance");
export const generateMetadata = titledAs("disputes");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "finance");
  setRequestLocale(locale);
  return <DisputesPage />;
}
