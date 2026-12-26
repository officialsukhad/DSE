import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { AssignmentsPage } from "../../../../components/learning/student-tasks-pages";
import { TasksPage } from "../../../../components/learning/tasks-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor", "student");
export const generateMetadata = titledAs("assignments");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "tutor", "student");
  setRequestLocale(locale);
  return workspace === "student" ? <AssignmentsPage /> : <TasksPage />;
}
