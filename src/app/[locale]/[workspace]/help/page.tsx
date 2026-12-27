import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { HelpArticlesPage } from "../../../../components/help/help-articles-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("support");
export const generateMetadata = titledAs("helpCentre");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "support");
  setRequestLocale(locale);
  return <HelpArticlesPage />;
}
