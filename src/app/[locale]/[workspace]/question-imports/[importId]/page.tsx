import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ImportPage } from "../../../../../components/learning/imports-pages";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; importId: string }> };

export const generateMetadata = titledAs("questionBank");

export default async function Page({ params }: Props) {
  const { locale, workspace, importId } = await params;
  requireWorkspace(workspace, "tutor");
  setRequestLocale(locale);
  return <ImportPage importId={importId} />;
}
