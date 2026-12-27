import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ThreadPage } from "../../../../../components/community/thread-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; threadId: string }> };

export const generateMetadata = titledAs("community");

export default async function Page({ params }: Props) {
  const { locale, workspace, threadId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <ThreadPage threadId={threadId} />;
}
