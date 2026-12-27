import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { DocumentsPage } from "../../../../components/learning/documents-page";
import { StudentDocumentsPage } from "../../../../components/learning/student-documents-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor", "student");
export const generateMetadata = titledAs("digitalNotes");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const isStudent = requireWorkspace(workspace, "tutor", "student") === "student";
  setRequestLocale(locale);
  return isStudent ? <StudentDocumentsPage /> : <DocumentsPage />;
}
