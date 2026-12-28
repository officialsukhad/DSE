import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { PermissionsPage } from "../../../../components/system/permissions-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin");
export const generateMetadata = titledAs("permissions");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "admin");
  setRequestLocale(locale);
  return <PermissionsPage />;
}
