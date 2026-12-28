import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { MigrationBatchPage } from "../../../../../components/migration/migration-batch-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; batchId: string }> };

export const generateMetadata = titledAs("shopifyMigration");

export default async function Page({ params }: Props) {
  const { locale, workspace, batchId } = await params;
  requireWorkspace(workspace, "admin");
  setRequestLocale(locale);
  return <MigrationBatchPage batchId={batchId} />;
}
