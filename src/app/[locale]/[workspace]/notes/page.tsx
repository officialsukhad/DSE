import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { DocumentsPage } from "../../../../components/learning/documents-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor");
export const generateMetadata = titledAs("digitalNotes");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "tutor");
  setRequestLocale(locale);
  return <DocumentsPage />;
}
