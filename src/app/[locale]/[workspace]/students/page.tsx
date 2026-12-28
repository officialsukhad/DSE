import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { TutorStudentsPage } from "../../../../components/figures/course-figures-pages";
import { LearnersPage } from "../../../../components/learners/learners-page";
import { inWorkspaces, requireWorkspace, titledAs } from "../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => inWorkspaces("tutor", "admin", "support");
export const generateMetadata = titledAs("students");

/** The students of a tutor's courses, everyone's for a Super admin, and those of one's own tickets for Support. */
export default async function Page({ params }: Props) {
  const { locale, workspace } = await params;
  const owner = requireWorkspace(workspace, "tutor", "admin", "support");
  setRequestLocale(locale);
  return owner === "tutor" ? <TutorStudentsPage /> : <LearnersPage workspace={owner === "admin" ? "admin" : "support"} />;
}
