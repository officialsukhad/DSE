import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { DailyGamePage } from "../../../../components/game/daily-game-page";
import { StaffGamePage } from "../../../../components/game/staff-game-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("student", "tutor", "content", "admin");
export const generateMetadata = titledAs("dailyGame");

export default async function Page({ params }: Props) {
  const { locale, workspace: segment } = await params;
  const workspace = requireWorkspace(segment, "student", "tutor", "content", "admin");
  setRequestLocale(locale);
  return workspace === "tutor" || workspace === "content" || workspace === "admin" ? <StaffGamePage workspace={workspace} /> : <DailyGamePage />;
}
