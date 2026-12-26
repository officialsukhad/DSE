import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { DocumentPage } from "../../../../../components/learning/document-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; documentId: string }> };

export const generateMetadata = titledAs("digitalNotes");

export default async function Page({ params }: Props) {
  const { locale, workspace, documentId } = await params;
  requireWorkspace(workspace, "tutor");
  setRequestLocale(locale);
  return <DocumentPage documentId={documentId} />;
}
