import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { BannersPage } from "../../../../components/campaigns/banners-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin", "marketing", "content");
export const generateMetadata = titledAs("banners");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const own = requireWorkspace(workspace, "admin", "marketing", "content");
  setRequestLocale(locale);
  return <BannersPage workspace={own} />;
}
