import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { CoursePerformancePage } from "../../../../components/figures/course-figures-pages";
import { PerformancePage } from "../../../../components/figures/performance-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("student", "tutor");
export const generateMetadata = titledAs("performance");

/** A student's own figures, or those of a tutor's courses. */
export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const owner = requireWorkspace(workspace, "student", "tutor");
  setRequestLocale(locale);
  return owner === "student" ? <PerformancePage /> : <CoursePerformancePage />;
}
