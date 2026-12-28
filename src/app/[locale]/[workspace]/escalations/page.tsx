import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { EscalationsPage } from "../../../../components/support/escalations-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("finance", "tutor", "admin");
export const generateMetadata = titledAs("escalations");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const owner = requireWorkspace(workspace, "finance", "tutor", "admin");
  setRequestLocale(locale);
  return <EscalationsPage workspace={owner === "finance" || owner === "tutor" ? owner : "admin"} />;
}
