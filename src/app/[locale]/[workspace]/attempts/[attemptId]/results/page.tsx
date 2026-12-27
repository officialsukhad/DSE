import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ResultsPage } from "../../../../../../components/learning/results-page";
import { requireWorkspace, titledAs } from "../../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; attemptId: string }> };

export const generateMetadata = titledAs("mockTests");

export default async function Page({ params }: Props) {
  const { locale, workspace, attemptId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <ResultsPage attemptId={attemptId} />;
}
