import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { StaffRequestsPage } from "../../../../components/requests/staff-requests-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin");
export const generateMetadata = titledAs("dataRequests");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "admin");
  setRequestLocale(locale);
  return <StaffRequestsPage />;
}
