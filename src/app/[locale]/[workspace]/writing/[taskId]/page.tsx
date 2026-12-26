import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { WorkPage } from "../../../../../components/learning/work-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; taskId: string }> };

export const generateMetadata = titledAs("writingStudio");

export default async function Page({ params }: Props) {
  const { locale, workspace, taskId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <WorkPage taskId={taskId} />;
}
