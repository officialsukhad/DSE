import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ManagedGroupsPage } from "../../../../components/giving/managed-groups-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin", "finance");
export const generateMetadata = titledAs("groupOrders");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "admin", "finance");
  setRequestLocale(locale);
  return <ManagedGroupsPage />;
}
