import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { VideoPage } from "../../../../../components/learning/video-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; videoId: string }> };

export const generateMetadata = titledAs("videoLibrary");

export default async function Page({ params }: Props) {
  const { locale, workspace, videoId } = await params;
  requireWorkspace(workspace, "tutor");
  setRequestLocale(locale);
  return <VideoPage videoId={videoId} />;
}
