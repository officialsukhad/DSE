import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { QuestionBankPage } from "../../../../components/learning/question-bank-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor");
export const generateMetadata = titledAs("questionBank");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "tutor");
  setRequestLocale(locale);
  return <QuestionBankPage />;
}
