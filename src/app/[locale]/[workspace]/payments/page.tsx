import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { PaymentsPage } from "../../../../components/commerce/finance-lists";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("finance", "admin");
export const generateMetadata = titledAs("payments");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const owner = requireWorkspace(workspace, "finance", "admin");
  setRequestLocale(locale);
  return <PaymentsPage workspace={owner === "admin" ? "admin" : "finance"} />;
}
