"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import type { z } from "zod";
import { checklistItems, maximumChoices, programmesResponseSchema, type ProgrammeSummary } from "../../contracts/jupas";
import { linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { withQuery } from "../catalogue/public-read";
import { useTypedSearch } from "../catalogue/use-typed-search";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, PageFrame, Said, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { Tabs } from "../controls/tabs";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { Choices } from "./choices";
import { DataNotice, jupasSite } from "./data-notice";
import { Scenarios } from "./scenarios";
import { useJupasPlan, type JupasPlanWork } from "./use-plan";

/** Programmes, the student's own grades to try, choices in order, and what is left to do. It promises no place. */
export function JupasPage() {
  return useWorkspaceViewer() && <Jupas />;
}

function Jupas() {
  const t = useTranslations("jupas");
  const work = useJupasPlan();
  const { plan, failure, reload, request, isOutdated } = work;
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide isLoading={!plan && !failure} failure={plan ? null : failure} onRetry={() => void reload()}>
      <p className={commerce.box}>
        {t("noPromise")}{" "}
        <a href={jupasSite} rel="noopener">
          {t("official")}
        </a>
      </p>
      <div role="alert">{isOutdated && <p>{t("changedElsewhere")}</p>}</div>
      <FormProblem failure={request.failure} waitSeconds={request.waitSeconds} />
      {plan && (
        <Tabs
          label={t("parts")}
          items={[
            { id: "programmes", label: t("programmes"), content: <Programmes work={work} /> },
            { id: "grades", label: t("grades"), content: <Scenarios work={work} plan={plan} /> },
            { id: "choices", label: t("choices"), content: <Choices work={work} plan={plan} /> },
            { id: "checklist", label: t("checklist"), content: <Checklist work={work} /> },
          ]}
        />
      )}
    </PageFrame>
  );
}

const areas = ["arts", "business", "design", "education", "engineering", "health", "law", "science", "socialSciences", "other"] as const;
const every = "-";
type ProgrammesPage = z.infer<typeof programmesResponseSchema>;

function Programmes({ work }: { work: JupasPlanWork }) {
  const t = useTranslations("jupas");
  const [search, setSearch] = useState("");
  const typed = useTypedSearch("", (text) => setSearch(text.length < 2 ? "" : text));
  const [area, setArea] = useState<string>(every);
  const [institution, setInstitution] = useState<string>(every);
  const locale = useLocale();
  const path = withQuery("/jupas/programmes", { locale, q: search || undefined, area: area === every ? undefined : area, institution: institution === every ? undefined : institution });
  /** The universities and the release, which no filter changes. */
  const { data: whole } = useOwn(withQuery("/jupas/programmes", { locale, limit: "1" }), programmesResponseSchema);
  const institutions = whole?.institutions ?? [];
  return (
    <div className={commerce.stack}>
      <div role="search" aria-label={t("search")} className={commerce.filters}>
        <div className={commerce.wideField}>
          <TextField type="search" label={t("search")} help={t("searchHelp")} autoComplete="off" maxLength={100} {...typed.fieldProps} />
        </div>
        <Select label={t("area")} placeholder={t("area")} options={[{ id: every, label: t("everything") }, ...areas.map((id) => ({ id, label: t(`areas.${id}`) }))]} value={area} onChange={(id) => setArea(String(id))} />
        <Select label={t("institution")} placeholder={t("institution")} options={[{ id: every, label: t("everything") }, ...institutions.map((id) => ({ id, label: id }))]} value={institution} onChange={(id) => setInstitution(String(id))} />
      </div>
      <Found key={path} path={path} work={work} />
    </div>
  );
}

function Found({ path, work }: { path: `/${string}`; work: JupasPlanWork }) {
  const t = useTranslations("jupas");
  const [said, setSaid] = useState("");
  const pages = useOwnPages<ProgrammeSummary, ProgrammesPage>(path, programmesResponseSchema);
  const data = pages.first?.data;
  const none =
    data === null ? (
      <div className={commerce.box}>
        <strong>{t("noData")}</strong>
        <p>{t("noDataHelp")}</p>
        <p>
          <a href={jupasSite} rel="noopener">
            {t("official")}
          </a>
        </p>
      </div>
    ) : (
      t("noneFound")
    );
  return (
    <>
      <Said>{said}</Said>
      {data && <DataNotice data={data} />}
      <ListOfPages pages={pages} label={t("programmes")} empty={none}>
        {(programme) => <One key={programme.code} programme={programme} work={work} onSaid={setSaid} />}
      </ListOfPages>
    </>
  );
}

function One({ programme: { code, title, institution, area }, work, onSaid }: { programme: ProgrammeSummary; work: JupasPlanWork; onSaid: (words: string) => void }) {
  const t = useTranslations("jupas");
  const locale = useLocale();
  return (
    <li className={commerce.item}>
      <Link href={linkedPagePath(locale, "jupasProgramme", { programmeCode: code })} className={commerce.name}>
        {code} {title}
      </Link>
      <p className={commerce.row}>
        <span>{institution}</span>
        <StateBadge>{t(`areas.${area}`)}</StateBadge>
      </p>
      <ChoiceButton code={code} title={title} work={work} onSaid={onSaid} />
    </li>
  );
}

/** Puts a programme at the end of the choices, or takes it out again. */
export function ChoiceButton({ code, title, work, onSaid }: { code: string; title: string; work: JupasPlanWork; onSaid: (words: string) => void }) {
  const t = useTranslations("jupas");
  const { plan, request, change } = work;
  if (!plan) return null;
  const isChosen = plan.choices.includes(code);
  const isFull = !isChosen && plan.choices.length >= maximumChoices;
  const label = t(isChosen ? "takeOut" : "addChoice");
  return (
    <div className={commerce.row}>
      <Button
        variant="outline"
        aria-label={`${label}: ${code} ${title}`}
        isDisabled={isFull || request.isPending || request.waitSeconds > 0}
        onPress={async () => {
          const isSaved = await change(({ choices }) => ({ choices: isChosen ? choices.filter((other) => other !== code) : [...choices, code] }));
          if (isSaved) onSaid(t(isChosen ? "takenOut" : "added", { code }));
        }}
      >
        {label}
      </Button>
      {isFull && <span className={commerce.note}>{t("full", { count: maximumChoices })}</span>}
    </div>
  );
}

function Checklist({ work: { plan, request, change } }: { work: JupasPlanWork }) {
  const t = useTranslations("jupas");
  if (!plan) return null;
  return (
    <div className={commerce.stack}>
      <p>{t("checklistIntro")}</p>
      <p role="status">{t("checklistDone", { done: plan.checklist.length, count: checklistItems.length })}</p>
      {checklistItems.map((item) => (
        <Checkbox
          key={item}
          label={t(`tasks.${item}`)}
          help={t(`tasksHelp.${item}`)}
          isSelected={plan.checklist.includes(item)}
          isReadOnly={request.isPending || request.waitSeconds > 0}
          onChange={(isDone) => void change(({ checklist }) => ({ checklist: isDone ? [...checklist, item] : checklist.filter((other) => other !== item) }))}
        />
      ))}
      <p className={commerce.note}>{t("checklistDates")}</p>
    </div>
  );
}
