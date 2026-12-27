import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { SettingsPage } from "../../../../components/account/settings-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("student", "tutor");
export const generateMetadata = titledAs("settings");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "student", "tutor");
  setRequestLocale(locale);
  return <SettingsPage />;
}
