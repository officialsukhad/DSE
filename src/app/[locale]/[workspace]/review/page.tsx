import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ContentReviewPage } from "../../../../components/library/library-pages";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("content");
export const generateMetadata = titledAs("review");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "content");
  setRequestLocale(locale);
  return <ContentReviewPage />;
}
