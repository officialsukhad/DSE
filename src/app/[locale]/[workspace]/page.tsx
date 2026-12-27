import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { StudentHomePage } from "../../../components/learning/student-home-page";
import { workspaceWithSegment } from "../../../contracts/routes";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, workspace: segment } = await params;
  const workspace = workspaceWithSegment(segment);
  if (!workspace) return {};
  const t = await getTranslations({ locale });
  return { title: t(`workspace.${workspace}`) };
}

/** Placeholder. The stage that builds a workspace replaces its first page. */
export default async function WorkspaceHomePage({ params }: Props) {
  const { locale, workspace: segment } = await params;
  const workspace = workspaceWithSegment(segment);
  if (!workspace) notFound();
  setRequestLocale(locale);
  if (workspace === "student") return <StudentHomePage />;
  const t = await getTranslations({ locale });
  return (
    <>
      <h1>{t(`workspace.${workspace}`)}</h1>
      <p>{t("workspacePage.empty")}</p>
    </>
  );
}
