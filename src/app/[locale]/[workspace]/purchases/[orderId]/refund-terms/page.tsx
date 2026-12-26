import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { RefundTermsPage } from "../../../../../../components/commerce/refund-terms-page";
import { requireWorkspace, titledAs } from "../../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; orderId: string }> };

export const generateMetadata = titledAs("purchases");

export default async function Page({ params }: Props) {
  const { locale, workspace, orderId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <RefundTermsPage orderId={orderId} />;
}
