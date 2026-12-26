import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { StaffOrderPage } from "../../../../../components/commerce/staff-order-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; orderId: string }> };

export const generateMetadata = titledAs("orders");

export default async function Page({ params }: Props) {
  const { locale, workspace, orderId } = await params;
  const owner = requireWorkspace(workspace, "finance", "admin");
  setRequestLocale(locale);
  return <StaffOrderPage orderId={orderId} workspace={owner === "admin" ? "admin" : "finance"} />;
}
