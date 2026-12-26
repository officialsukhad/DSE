import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { TestPage } from "../../../../../components/learning/test-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; testId: string }> };

export const generateMetadata = titledAs("mockTests");

export default async function Page({ params }: Props) {
  const { locale, workspace, testId } = await params;
  requireWorkspace(workspace, "tutor");
  setRequestLocale(locale);
  return <TestPage testId={testId} />;
}
