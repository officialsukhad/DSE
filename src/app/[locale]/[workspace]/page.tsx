import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { linkedPagePath, workspaceWithSegment } from "../../../contracts/routes";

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
  const t = await getTranslations({ locale });
  return (
    <>
      <h1>{t(`workspace.${workspace}`)}</h1>
      <p>{t("workspacePage.empty")}</p>
      {workspace === "student" && (
        <p>
          <Link href={linkedPagePath(locale, "wishlist")}>{t("wishlist.title")}</Link>
        </p>
      )}
    </>
  );
}
