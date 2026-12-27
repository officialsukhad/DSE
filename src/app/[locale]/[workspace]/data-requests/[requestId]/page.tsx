import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { StaffRequestPage } from "../../../../../components/requests/staff-requests-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; requestId: string }> };

export const generateMetadata = titledAs("dataRequests");

export default async function Page({ params }: Props) {
  const { locale, workspace, requestId } = await params;
  requireWorkspace(workspace, "admin");
  setRequestLocale(locale);
  return <StaffRequestPage requestId={requestId} />;
}
