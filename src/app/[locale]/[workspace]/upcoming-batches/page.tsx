import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ContentPage } from "../../../../components/publishing/content-pages";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin", "content");
export const generateMetadata = titledAs("upcomingBatches");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "admin", "content");
  setRequestLocale(locale);
  return <ContentPage kinds={["batches"]} />;
}
