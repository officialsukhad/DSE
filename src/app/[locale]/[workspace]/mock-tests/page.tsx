import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { MockTestsPage } from "../../../../components/learning/student-tests-pages";
import { TestsPage } from "../../../../components/learning/tests-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor", "student");
export const generateMetadata = titledAs("mockTests");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "tutor", "student");
  setRequestLocale(locale);
  return workspace === "student" ? <MockTestsPage /> : <TestsPage />;
}
