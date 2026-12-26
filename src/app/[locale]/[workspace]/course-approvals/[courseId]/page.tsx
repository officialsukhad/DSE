import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { CourseReviewPage } from "../../../../../components/publishing/course-review";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; courseId: string }> };

export const generateMetadata = titledAs("courseApprovals");

export default async function Page({ params }: Props) {
  const { locale, workspace, courseId } = await params;
  requireWorkspace(workspace, "admin");
  setRequestLocale(locale);
  return <CourseReviewPage courseId={courseId} />;
}
