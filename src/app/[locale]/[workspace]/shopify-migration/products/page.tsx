import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { MigrationProductsPage } from "../../../../../components/migration/migration-products-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin");
export const generateMetadata = titledAs("shopifyMigration");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  requireWorkspace(workspace, "admin");
  setRequestLocale(locale);
  return <MigrationProductsPage />;
}
