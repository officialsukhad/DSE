import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { DocumentsPage } from "../../../../components/learning/documents-page";
import { StudentDocumentsPage } from "../../../../components/learning/student-documents-page";
import { ContentNotesPage } from "../../../../components/library/library-pages";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor", "student", "content");
export const generateMetadata = titledAs("digitalNotes");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const owner = requireWorkspace(workspace, "tutor", "student", "content");
  setRequestLocale(locale);
  if (owner === "content") return <ContentNotesPage />;
  return owner === "student" ? <StudentDocumentsPage /> : <DocumentsPage />;
}
