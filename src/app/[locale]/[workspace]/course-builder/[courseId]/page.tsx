import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { CourseEditorPage } from "../../../../../components/publishing/course-editor";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; courseId: string }> };

export const generateMetadata = titledAs("courseBuilder");

export default async function Page({ params }: Props) {
  const { locale, workspace, courseId } = await params;
  requireWorkspace(workspace, "tutor");
  setRequestLocale(locale);
  return <CourseEditorPage courseId={courseId} />;
}
