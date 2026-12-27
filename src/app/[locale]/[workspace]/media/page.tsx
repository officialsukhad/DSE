import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { MediaPage } from "../../../../components/media/media-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("content");
export const generateMetadata = titledAs("media");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "content");
  setRequestLocale(locale);
  return <MediaPage />;
}
