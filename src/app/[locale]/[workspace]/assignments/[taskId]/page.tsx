import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { TaskPage } from "../../../../../components/learning/task-page";
import { WorkPage } from "../../../../../components/learning/work-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; taskId: string }> };

export const generateMetadata = titledAs("assignments");

export default async function Page({ params }: Props) {
  const { locale, workspace, taskId } = await params;
  requireWorkspace(workspace, "tutor", "student");
  setRequestLocale(locale);
  return workspace === "student" ? <WorkPage taskId={taskId} /> : <TaskPage taskId={taskId} />;
}
