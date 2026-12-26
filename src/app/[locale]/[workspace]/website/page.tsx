import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ContentPage } from "../../../../components/publishing/content-pages";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin", "content");
export const generateMetadata = titledAs("website");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  // The Content workspace has pages of its own for articles and questions.
  const isAdmin = requireWorkspace(workspace, "admin", "content") === "admin";
  setRequestLocale(locale);
  return <ContentPage kinds={isAdmin ? ["pages", "articles", "faqs"] : ["pages"]} />;
}
