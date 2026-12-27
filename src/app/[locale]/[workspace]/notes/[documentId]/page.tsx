import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { DocumentPage } from "../../../../../components/learning/document-page";
import { ReaderPage } from "../../../../../components/learning/reader-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; documentId: string }> };

export const generateMetadata = titledAs("digitalNotes");

export default async function Page({ params }: Props) {
  const { locale, workspace, documentId } = await params;
  const isStudent = requireWorkspace(workspace, "tutor", "student") === "student";
  setRequestLocale(locale);
  return isStudent ? <ReaderPage documentId={documentId} /> : <DocumentPage documentId={documentId} />;
}
