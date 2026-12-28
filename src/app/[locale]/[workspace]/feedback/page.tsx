import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { StaffFeedbackPage } from "../../../../components/feedback/staff-feedback-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor", "admin", "support", "content");
export const generateMetadata = titledAs("feedback");

export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const found = requireWorkspace(workspace, "tutor", "admin", "support", "content");
  const owner = (["tutor", "admin", "support"] as const).find((one) => one === found) ?? "content";
  setRequestLocale(locale);
  return <StaffFeedbackPage workspace={owner} />;
}
