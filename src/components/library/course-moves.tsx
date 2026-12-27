"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { copyCourseRequestSchema, managedTutorsResponseSchema, moveCourseRequestSchema } from "../../contracts/operations";
import { managedCourseSchema, type ManagedCourse } from "../../contracts/publishing";
import { linkedPagePath } from "../../contracts/routes";
import { Said, Section } from "../commerce/parts";
import { Action } from "../operations/action";
import { managedCoursePath } from "../publishing/course-editor";
import { useAll } from "../publishing/use-all";
import { useWorkspaceViewer } from "../shell/workspace-frame";

/** For a Super admin: gives the course and its materials to another tutor. */
export function MoveCourse(props: { course: ManagedCourse; onMoved: () => void }) {
  return useWorkspaceViewer()?.permissions.includes("role.grant") ? <Move {...props} /> : null;
}

function Move({ course: { id, version, ownerName }, onMoved }: { course: ManagedCourse; onMoved: () => void }) {
  const t = useTranslations("library");
  const { items, hasFailed } = useAll("/managed-tutors", managedTutorsResponseSchema);
  const [said, setSaid] = useState("");
  const tutors = (items ?? []).map((tutor) => ({ id: tutor.id, label: `${tutor.name ?? t("noName")} (${t("courses", { count: tutor.courses })})` }));
  return (
    <Section title={t("move")}>
      <Said>{said}</Said>
      <p>{t("owner", { name: ownerName ?? t("noName") })}</p>
      {hasFailed && <p role="status">{t("noTutorList")}</p>}
      <Action
        id={`move ${id}`}
        label={t("moveCourse")}
        intro={t("moveHelp")}
        isDisabled={tutors.length === 0}
        isHeld
        fields={[
          { name: "tutorId", label: t("newTutor"), kind: "choice", options: tutors },
          { name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 },
        ]}
        schema={moveCourseRequestSchema}
        call={({ tutorId, reason }) => ({ path: `${managedCoursePath(id)}/owner`, body: { version, tutorId, reason } })}
        onDone={() => {
          setSaid(t("moved"));
          onMoved();
        }}
        onOutdated={onMoved}
      />
    </Section>
  );
}

/** For the course's tutor: a new draft with the same content. */
export function CopyCourse({ course: { id, content } }: { course: ManagedCourse }) {
  const t = useTranslations("library");
  const locale = useLocale();
  const [copy, setCopy] = useState<string | null>(null);
  return (
    <Section title={t("copy")}>
      <Said>{copy ? t("copied") : ""}</Said>
      {copy && <Link href={linkedPagePath(locale, "courseEditor", { courseId: copy })}>{t("openCopy")}</Link>}
      <Action
        id={`copy ${id}`}
        label={t("copyCourse")}
        intro={t("copyHelp")}
        fields={[
          { name: "title.en", label: t("titleEn"), max: 150 },
          { name: "title.zh-HK", label: t("titleZh"), max: 150 },
        ]}
        start={{ "title.en": content.title.en ?? "", "title.zh-HK": content.title["zh-HK"] ?? "" }}
        schema={copyCourseRequestSchema}
        reply={managedCourseSchema}
        call={(typed) => ({ path: `${managedCoursePath(id)}/copies`, body: { title: { en: typed["title.en"], "zh-HK": typed["title.zh-HK"] } } })}
        onDone={(made) => setCopy(made.id)}
      />
    </Section>
  );
}
