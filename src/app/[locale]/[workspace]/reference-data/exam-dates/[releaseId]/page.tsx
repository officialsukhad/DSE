import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ExamReleasePage } from "../../../../../../components/planning/exam-release-page";
import { requireWorkspace, titledAs } from "../../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; releaseId: string }> };

export const generateMetadata = titledAs("referenceData");

export default async function Page({ params }: Props) {
  const { locale, workspace, releaseId } = await params;
  const owner = requireWorkspace(workspace, "admin", "content");
  setRequestLocale(locale);
  return <ExamReleasePage releaseId={releaseId} workspace={owner === "admin" ? "admin" : "content"} />;
}
