import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { StudentCoursePage } from "../../../../../components/learning/student-course-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; courseId: string }> };

export const generateMetadata = titledAs("myCourses");

export default async function Page({ params }: Props) {
  const { locale, workspace, courseId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <StudentCoursePage courseId={courseId} />;
}
