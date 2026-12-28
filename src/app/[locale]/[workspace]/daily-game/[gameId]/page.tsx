import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { GamePage } from "../../../../../components/game/game-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; gameId: string }> };

export const generateMetadata = titledAs("dailyGame");

export default async function Page({ params }: Props) {
  const { locale, workspace, gameId } = await params;
  requireWorkspace(workspace, "student");
  setRequestLocale(locale);
  return <GamePage gameId={gameId} />;
}
