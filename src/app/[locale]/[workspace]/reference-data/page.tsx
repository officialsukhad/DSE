import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ReferenceDataPage } from "../../../../components/planning/reference-data-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin", "content");
export const generateMetadata = titledAs("referenceData");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const owner = requireWorkspace(workspace, "admin", "content");
  setRequestLocale(locale);
  return <ReferenceDataPage workspace={owner === "admin" ? "admin" : "content"} />;
}
