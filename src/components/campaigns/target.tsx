"use client";

import { useLocale, useTranslations } from "next-intl";
import type { CampaignTarget } from "../../contracts/campaigns";
import { coursesResponseSchema } from "../../contracts/catalogue";
import { articlesResponseSchema } from "../../contracts/site-content";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Select } from "../controls/select";
import { useSubjects } from "../planning/use-subjects";
import { useAll } from "../publishing/use-all";

export type TargetForm = { kind: CampaignTarget["kind"]; slug: string; subject: string };
export const targetForm = (target: CampaignTarget): TargetForm => ({ kind: target.kind, slug: "slug" in target ? target.slug : "", subject: "subject" in target ? (target.subject ?? "") : "" });
export function targetOf({ kind, slug, subject }: TargetForm) {
  if (kind === "course" || kind === "article") return { kind, slug };
  return kind === "catalogue" ? { kind, subject: subject || null } : { kind };
}

const kinds = ["none", "course", "article", "catalogue", "dailyGame"] as const;
const everySubject = "-";

/** Only pages of this site can be chosen, and only public ones. */
export function TargetFields({ value, onChange }: { value: TargetForm; onChange: (value: TargetForm) => void }) {
  const t = useTranslations("campaigns");
  const all = useTranslations("shared");
  const locale = useLocale();
  const subjects = useSubjects();
  const { kind, slug, subject } = value;
  const courses = useAll(kind === "course" ? withQuery("/courses", { locale }) : null, coursesResponseSchema);
  const articles = useAll(kind === "article" ? withQuery("/articles", { locale }) : null, articlesResponseSchema);
  const list = kind === "course" ? courses : articles;
  const options = (list.items ?? []).map((item) => ({ id: item.slug, label: item.title }));
  if (slug && list.items && !options.some(({ id }) => id === slug)) options.push({ id: slug, label: t("notPublic", { address: slug }) });
  return (
    <div className={commerce.fields}>
      <Select name="target" label={t("leadsTo")} placeholder={all("choose")} options={kinds.map((id) => ({ id, label: t(`targets.${id}`) }))} value={kind} onChange={(next) => onChange({ kind: next as TargetForm["kind"], slug: "", subject: "" })} />
      {(kind === "course" || kind === "article") && (
        <Select name="target.slug" label={t(`targets.${kind}`)} placeholder={all("choose")} {...(list.hasFailed && { help: t("noList") })} options={options} value={slug || null} onChange={(next) => onChange({ ...value, slug: String(next) })} />
      )}
      {kind === "catalogue" && (
        <Select
          name="target.subject"
          label={t("subject")}
          placeholder={all("choose")}
          options={[{ id: everySubject, label: t("everySubject") }, ...subjects.with(subject ? [subject] : [])]}
          value={subject || everySubject}
          onChange={(next) => onChange({ ...value, subject: next === everySubject ? "" : String(next) })}
        />
      )}
    </div>
  );
}
