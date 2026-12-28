import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ExamCalendarPage } from "../../../../components/planning/exam-calendar-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("student");
export const generateMetadata = titledAs("examCalendar");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <ExamCalendarPage />;
}
