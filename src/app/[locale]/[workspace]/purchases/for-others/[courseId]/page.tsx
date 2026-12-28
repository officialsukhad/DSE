import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { GivePage } from "../../../../../../components/giving/give-page";
import { requireWorkspace, titledAs } from "../../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; courseId: string }> };

export const generateMetadata = titledAs("purchases");

export default async function Page({ params }: Props) {
  const { locale, workspace, courseId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <GivePage courseId={courseId} />;
}
