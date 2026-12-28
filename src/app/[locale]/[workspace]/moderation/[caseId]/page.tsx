import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { CasePage } from "../../../../../components/moderation/case-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; caseId: string }> };

export const generateMetadata = titledAs("moderation");

export default async function Page({ params }: Props) {
  const { locale, workspace: segment, caseId } = await params;
  const workspace = requireWorkspace(segment, "admin", "support");
  setRequestLocale(locale);
  return <CasePage workspace={workspace === "admin" ? "admin" : "support"} caseId={caseId} />;
}
