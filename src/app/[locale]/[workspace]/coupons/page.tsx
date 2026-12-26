import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { CouponsPage } from "../../../../components/commerce/coupons-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("marketing", "admin");
export const generateMetadata = titledAs("coupons");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "marketing", "admin");
  setRequestLocale(locale);
  return <CouponsPage />;
}
