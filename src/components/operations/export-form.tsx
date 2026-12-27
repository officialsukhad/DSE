"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { exportRequestSchema, type exportKinds } from "../../contracts/operations";
import { Said } from "../commerce/parts";
import { saveText } from "../learning/csv";
import { hongKongToday } from "../learning/time";
import { Action } from "./action";

export type ExportKind = (typeof exportKinds)[number];

type ExportFormProps = {
  /** What this page's staff may take out. */
  kinds: readonly ExportKind[];
  courses?: readonly { id: string; label: string }[];
};

/** A file of figures or records. It is recorded with its reason, and the browser saves it. */
export function ExportForm({ kinds, courses = [] }: ExportFormProps) {
  const t = useTranslations("exports");
  const [said, setSaid] = useState("");
  return (
    <>
      <Said>{said}</Said>
      <Action<string>
        id={`export ${kinds.join(" ")}`}
        label={t("make")}
        intro={t("intro")}
        fields={[
          { name: "kind", label: t("kind"), kind: "choice", options: kinds.map((id) => ({ id, label: t(`kinds.${id}`) })) },
          { name: "from", label: t("from"), kind: "date" },
          { name: "to", label: t("to"), help: t("toHelp"), kind: "date" },
          ...(courses.length > 0 ? [{ name: "courseId", label: t("course"), kind: "choice" as const, options: courses, isOptional: true }] : []),
          { name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 },
        ]}
        start={{ to: hongKongToday() }}
        schema={exportRequestSchema}
        call={({ kind, from, to, courseId, reason }) => ({ path: "/exports", body: { kind, from, to, courseId: courseId || null, reason } })}
        isText
        onDone={(file, { kind, from, to }) => {
          saveText(`${kind}-${from}-${to}.csv`, file);
          setSaid(t("done"));
        }}
      />
    </>
  );
}
