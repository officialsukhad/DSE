import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { LessonPage } from "../../../../../../../components/learning/lesson-page";
import { requireWorkspace, titledAs } from "../../../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; courseId: string; lessonId: string }> };

export const generateMetadata = titledAs("myCourses");

export default async function Page({ params }: Props) {
  const { locale, workspace, courseId, lessonId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <LessonPage courseId={courseId} lessonId={lessonId} />;
}
