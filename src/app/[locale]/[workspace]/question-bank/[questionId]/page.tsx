import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { QuestionPage } from "../../../../../components/learning/question-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; questionId: string }> };

export const generateMetadata = titledAs("questionBank");

export default async function Page({ params }: Props) {
  const { locale, workspace, questionId } = await params;
  requireWorkspace(workspace, "tutor");
  setRequestLocale(locale);
  return <QuestionPage questionId={questionId} />;
}
