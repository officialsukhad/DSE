import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { MyCoursesPage } from "../../../../components/commerce/my-courses-page";
import { TutorCoursesPage } from "../../../../components/publishing/course-lists";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("student", "tutor");
export const generateMetadata = titledAs("myCourses");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const asked = requireWorkspace(workspace, "student", "tutor");
  setRequestLocale(locale);
  return asked === "tutor" ? <TutorCoursesPage /> : <MyCoursesPage />;
}
