import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { SystemSettingsPage } from "../../../../components/system/system-settings-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin");
export const generateMetadata = titledAs("systemSettings");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "admin");
  setRequestLocale(locale);
  return <SystemSettingsPage />;
}
