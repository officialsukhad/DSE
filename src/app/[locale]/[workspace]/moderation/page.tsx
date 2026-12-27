import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { ModerationPage } from "../../../../components/moderation/moderation-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("admin", "support");
export const generateMetadata = titledAs("moderation");

export default async function Page({ params }: Props) {
  const { locale, workspace: segment } = await params;
  const workspace = requireWorkspace(segment, "admin", "support");
  setRequestLocale(locale);
  return <ModerationPage workspace={workspace === "admin" ? "admin" : "support"} />;
}
