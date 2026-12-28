import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { GroupPage } from "../../../../../../components/giving/group-page";
import { requireWorkspace, titledAs } from "../../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; groupId: string }> };

export const generateMetadata = titledAs("purchases");

export default async function Page({ params }: Props) {
  const { locale, workspace, groupId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <GroupPage groupId={groupId} />;
}
