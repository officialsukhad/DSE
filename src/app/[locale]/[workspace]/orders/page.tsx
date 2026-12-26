import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { OrdersPage } from "../../../../components/commerce/finance-lists";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("finance", "admin");
export const generateMetadata = titledAs("orders");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const owner = requireWorkspace(workspace, "finance", "admin");
  setRequestLocale(locale);
  return <OrdersPage workspace={owner === "admin" ? "admin" : "finance"} />;
}
