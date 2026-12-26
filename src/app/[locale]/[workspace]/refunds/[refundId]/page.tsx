import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { StaffRefundPage } from "../../../../../components/commerce/staff-refund-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; refundId: string }> };

export const generateMetadata = titledAs("refunds");

export default async function Page({ params }: Props) {
  const { locale, workspace, refundId } = await params;
  const owner = requireWorkspace(workspace, "finance", "admin");
  setRequestLocale(locale);
  return <StaffRefundPage refundId={refundId} workspace={owner === "admin" ? "admin" : "finance"} />;
}
