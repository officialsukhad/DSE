import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { CourseStudentsPage } from "../../../../../components/figures/course-figures-pages";
import { LearnerPage } from "../../../../../components/learners/learner-page";
import { requireWorkspace, titledAs } from "../../staff-pages";

type Props = { params: Promise<{ locale: Locale; workspace: string; recordId: string }> };

export const generateMetadata = titledAs("students");

/** For a tutor the students of one course, and for a Super admin or Support one student. */
export default async function Page({ params }: Props) {
  const { locale, workspace: segment, recordId } = await params;
  const workspace = requireWorkspace(segment, "tutor", "admin", "support");
  setRequestLocale(locale);
  if (workspace === "tutor") return <CourseStudentsPage courseId={recordId} />;
  return <LearnerPage workspace={workspace === "admin" ? "admin" : "support"} learnerId={recordId} />;
}
