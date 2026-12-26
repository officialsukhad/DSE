import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { MyCoursesPage } from "../../../../components/commerce/my-courses-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("student");
export const generateMetadata = titledAs("myCourses");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <MyCoursesPage />;
}
