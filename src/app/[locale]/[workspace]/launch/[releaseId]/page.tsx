import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ReleaseRecordPage } from "../../../../../components/launch/release-record-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; releaseId: string }> };

export const generateMetadata = titledAs("launch");

export default async function Page({ params }: Props) {
  const { locale, workspace, releaseId } = await params;
  requireWorkspace(workspace, "admin");
  setRequestLocale(locale);
  return <ReleaseRecordPage releaseId={releaseId} />;
}
