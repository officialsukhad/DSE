"use client";

import { useLocale } from "next-intl";
import Link from "next/link";
import { linkedPagePath } from "../../contracts/routes";
import { useWorkspaceViewer } from "../shell/workspace-frame";

/** The name of a student, which leads to their page for staff who may open it. Finance has no such page. */
export function LearnerLink({ student: { id, name }, workspace }: { student: { id?: string | undefined; name: string }; workspace: "admin" | "support" | "finance" }) {
  const locale = useLocale();
  const mayOpen = useWorkspaceViewer()?.permissions.includes("learner.view");
  if (!id || !mayOpen || workspace === "finance") return name;
  return <Link href={linkedPagePath(locale, workspace === "admin" ? "adminLearner" : "supportLearner", { learnerId: id })}>{name}</Link>;
}
