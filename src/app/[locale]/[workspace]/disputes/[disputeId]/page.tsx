import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { DisputePage } from "../../../../../components/money/disputes-pages";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; disputeId: string }> };

export const generateMetadata = titledAs("disputes");

export default async function Page({ params }: Props) {
  const { locale, workspace, disputeId } = await params;
  requireWorkspace(workspace, "finance");
  setRequestLocale(locale);
  return <DisputePage disputeId={disputeId} />;
}
