import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ProgrammePage } from "../../../../../components/jupas/programme-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; programmeCode: string }> };

export const generateMetadata = titledAs("jupasPlanner");

export default async function Page({ params }: Props) {
  const { locale, workspace, programmeCode } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <ProgrammePage code={programmeCode} />;
}
