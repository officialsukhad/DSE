"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { checkProgrammeResponseSchema, dseSubjects, managedProgrammeSchema, type Comparison, type DseSubject, type JupasPlan, type ManagedProgramme } from "../../contracts/jupas";
import { dseLevels, type DseLevel } from "../../contracts/planner";
import { shownList } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { Action } from "../operations/action";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { OfficialSource } from "../planning/official-source";
import { SourceFields } from "../planning/release-parts";
import { focusField } from "../publishing/problem-list";
import { useDraft } from "../publishing/use-draft";
import { ComparisonResult, EarlierScores } from "./comparison";
import { programmeFormOf, programmeOf, type ProgrammeForm } from "./programme-form";
import { Rule } from "./programme-page";
import { GradeFields } from "./scenarios";
import { requirementWords } from "./score";
import { SubjectPicker } from "./subject-picker";

const areas = ["arts", "business", "design", "education", "engineering", "health", "law", "science", "socialSciences", "other"] as const;
const kinds = ["median", "lowerQuartile", "average", "expected"] as const;

type ProgrammeEditorProps = { path: `/${string}`; programme: ManagedProgramme | null; onSaved: (programme: ManagedProgramme) => void; onClose: () => void; onOutdated: () => void; onRemoved: (code: string) => void };

/** One programme: what it asks for, how it counts, and where that is written. */
export function ProgrammeEditor({ path, programme, onSaved, onClose, onOutdated, onRemoved }: ProgrammeEditorProps) {
  const t = useTranslations("jupasData");
  const j = useTranslations("jupas");
  const all = useTranslations();
  const revision = programme?.revision ?? 0;
  const work = useDraft(`${path} ${programme?.code ?? "new"}`, revision, programmeFormOf(programme));
  const { form, change } = work;
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const body = programmeOf(form, revision);
    const checked = managedProgrammeSchema.safeParse(body);
    const wrong = checked.success ? {} : errorsOfInput(all, checked.error, body);
    setErrors(wrong);
    if (!checked.success) return focusField(Object.keys(wrong)[0]!);
    const { code } = checked.data;
    const result = await request.send({ method: "PUT", path: `${path}/programmes/${encodeURIComponent(code)}`, body: checked.data, reply: managedProgrammeSchema });
    if (!result) return;
    if (result.ok) {
      work.drop();
      return onSaved(result.data);
    }
    if (result.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
    // For a new one, the code is already there, and the words say so.
    if (result.failure.code === "CONFLICT" && programme) onOutdated();
  };
  const levels = [...dseLevels].reverse().map((id) => ({ id, label: id === "U" ? j("unclassified") : id }));
  const subjects = dseSubjects.map((id) => ({ id, label: j(`subjects.${id}`) }));
  const rows = <Key extends "requirements" | "steps" | "weights" | "earlier">(key: Key) => ({
    items: form[key],
    edit: (index: number, part: Partial<ProgrammeForm[Key][number]>) => change({ [key]: form[key].map((one, at) => (at === index ? { ...one, ...part } : one)) } as Partial<ProgrammeForm>),
    add: (one: ProgrammeForm[Key][number]) => change({ [key]: [...form[key], one] } as Partial<ProgrammeForm>),
    remove: (index: number) => change({ [key]: form[key].filter((_, at) => at !== index) } as Partial<ProgrammeForm>),
  });
  const requirements = rows("requirements");
  const steps = rows("steps");
  const weights = rows("weights");
  const earlier = rows("earlier");
  const key = () => crypto.randomUUID();
  return (
    <>
      <KeptForm
        work={work}
        request={{ ...request, isGone: false, save: async () => save() }}
        errors={errors}
        label={t("save")}
        onSave={() => void save()}
        onClose={onClose}
        other={programme && <p>{programme.title.en}</p>}
      >
        <TextField name="code" label={t("code")} help={t("codeHelp")} maxLength={6} isReadOnly={programme !== null} value={form.code} onChange={(code) => change({ code })} />
        <div className={commerce.fields}>
          <TextField name="title.en" label={t("titleEn")} lang="en" maxLength={300} value={form.titleEn} onChange={(titleEn) => change({ titleEn })} />
          <TextField name="title.zh-HK" label={t("titleZh")} lang="zh-HK" maxLength={300} value={form.titleZh} onChange={(titleZh) => change({ titleZh })} />
          <TextField name="institution.en" label={t("institutionEn")} lang="en" maxLength={200} value={form.institutionEn} onChange={(institutionEn) => change({ institutionEn })} />
          <TextField name="institution.zh-HK" label={t("institutionZh")} lang="zh-HK" maxLength={200} value={form.institutionZh} onChange={(institutionZh) => change({ institutionZh })} />
        </div>
        <Select name="area" label={j("area")} placeholder={j("area")} options={areas.map((id) => ({ id, label: j(`areas.${id}`) }))} value={form.area} onChange={(area) => change({ area: area as ProgrammeForm["area"] })} />

        <h3>{j("requirements")}</h3>
        <p className={commerce.note}>{j("allNeeded")}</p>
        <Rows label={j("requirements")} rows={requirements} add={t("addRequirement")} most={15} fresh={(): ProgrammeForm["requirements"][number] => ({ key: key(), kind: "level", subject: "chinese", subjects: [], count: "1", atLeast: "3" })}>
          {(one, index) => (
            <>
              <Select name={`requirements.${index}.kind`} label={t("requirementKind")} placeholder={t("requirementKind")} options={(["level", "attained", "oneOf"] as const).map((id) => ({ id, label: t(`requirementKinds.${id}`) }))} value={one.kind} onChange={(kind) => requirements.edit(index, { kind: kind as typeof one.kind })} />
              {one.kind === "level" && <Select name={`requirements.${index}.subject`} label={j("subject")} placeholder={j("subject")} options={subjects} value={one.subject} onChange={(subject) => requirements.edit(index, { subject: subject as DseSubject })} />}
              {one.kind === "oneOf" && (
                <>
                  <TextField name={`requirements.${index}.count`} label={t("howMany")} inputMode="numeric" value={one.count} onChange={(count) => requirements.edit(index, { count })} />
                  <SubjectPicker name={`requirements.${index}.subjects`} label={t("fromSubjects")} empty={t("anyElective")} value={one.subjects} onChange={(next) => requirements.edit(index, { subjects: next })} />
                </>
              )}
              {one.kind !== "attained" && <Select name={`requirements.${index}.atLeast`} label={t("atLeast")} placeholder={t("atLeast")} options={levels} value={one.atLeast} onChange={(atLeast) => requirements.edit(index, { atLeast: atLeast as DseLevel })} />}
            </>
          )}
        </Rows>

        <h3>{j("rule")}</h3>
        <Checkbox label={t("hasRule")} help={t("hasRuleHelp")} isSelected={form.hasRule} onChange={(hasRule) => change({ hasRule })} />
        {form.hasRule && (
          <>
            <h4>{t("points")}</h4>
            <p className={commerce.note}>{t("pointsHelp")}</p>
            <div className={commerce.fields}>
              {levels.map(({ id, label }) => (
                <TextField key={id} name={`scoreRule.points.${id}`} label={t("pointsFor", { level: label })} inputMode="decimal" value={form.points[id]} onChange={(value) => change({ points: { ...form.points, [id]: value } })} />
              ))}
            </div>
            <h4>{t("steps")}</h4>
            <p className={commerce.note}>{t("stepsHelp")}</p>
            <Rows label={t("steps")} rows={steps} add={t("addStep")} most={12} fresh={() => ({ key: key(), count: "1", subjects: [], weight: "1" })}>
              {(one, index) => (
                <>
                  <TextField name={`scoreRule.steps.${index}.count`} label={t("best")} inputMode="numeric" value={one.count} onChange={(count) => steps.edit(index, { count })} />
                  <SubjectPicker name={`scoreRule.steps.${index}.subjects`} label={t("fromSubjects")} empty={t("anySubject")} value={one.subjects} onChange={(next) => steps.edit(index, { subjects: next })} />
                  <TextField name={`scoreRule.steps.${index}.weight`} label={t("times")} inputMode="decimal" value={one.weight} onChange={(weight) => steps.edit(index, { weight })} />
                </>
              )}
            </Rows>
            <h4>{t("weights")}</h4>
            <p className={commerce.note}>{t("weightsHelp")}</p>
            <Rows label={t("weights")} rows={weights} add={t("addWeight")} most={26} fresh={() => ({ key: key(), subject: dseSubjects.find((subject) => !form.weights.some((one) => one.subject === subject)) ?? "chinese", weight: "1" })}>
              {(one, index) => (
                <>
                  <Select label={j("subject")} placeholder={j("subject")} options={subjects.filter(({ id }) => id === one.subject || !form.weights.some((other) => other.subject === id))} value={one.subject} onChange={(subject) => weights.edit(index, { subject: subject as DseSubject })} />
                  <TextField name={`scoreRule.weights.${one.subject}`} label={t("times")} inputMode="decimal" value={one.weight} onChange={(weight) => weights.edit(index, { weight })} />
                </>
              )}
            </Rows>
            <SubjectPicker name="scoreRule.excluded" label={t("excluded")} help={t("excludedHelp")} empty={t("noneExcluded")} value={form.excluded} onChange={(excluded) => change({ excluded })} />
          </>
        )}

        <h3>{j("earlierTitle")}</h3>
        <p className={commerce.note}>{t("earlierHelp")}</p>
        <Rows label={j("earlierTitle")} rows={earlier} add={t("addEarlier")} most={12} fresh={(): ProgrammeForm["earlier"][number] => ({ key: key(), year: "", kind: "median", score: "" })}>
          {(one, index) => (
            <>
              <TextField name={`earlierScores.${index}.year`} label={t("year")} inputMode="numeric" value={one.year} onChange={(year) => earlier.edit(index, { year })} />
              <Select name={`earlierScores.${index}.kind`} label={t("figure")} placeholder={t("figure")} options={kinds.map((id) => ({ id, label: j(`kinds.${id}`) }))} value={one.kind} onChange={(kind) => earlier.edit(index, { kind: kind as typeof one.kind })} />
              <TextField name={`earlierScores.${index}.score`} label={t("figureScore")} inputMode="decimal" value={one.score} onChange={(score) => earlier.edit(index, { score })} />
            </>
          )}
        </Rows>

        <h3>{t("sourceOne")}</h3>
        <SourceFields value={form.source} onChange={(source) => change({ source })} />
      </KeptForm>
      {programme && (work.isChanged ? <p className={commerce.note}>{t("saveBeforeTry")}</p> : <TryRule path={path} code={programme.code} />)}
      {programme && (
        <Action
          id={`remove ${path} ${programme.code}`}
          label={t("removeProgramme")}
          named={programme.code}
          intro={t("removeProgrammeHelp")}
          isHeld
          call={() => ({ method: "DELETE", path: withQuery(`${path}/programmes/${encodeURIComponent(programme.code)}`, { revision: String(revision) }) })}
          onOutdated={onOutdated}
          onDone={() => {
            work.drop();
            onRemoved(programme.code);
          }}
        />
      )}
    </>
  );
}

type RowsProps<Row> = {
  label: string;
  rows: { items: readonly Row[]; add: (row: Row) => void; remove: (index: number) => void };
  add: string;
  most: number;
  fresh: () => Row;
  children: (row: Row, index: number) => ReactNode;
};

function Rows<Row extends { key: string }>({ label, rows, add, most, fresh, children }: RowsProps<Row>) {
  const t = useTranslations("jupasData");
  return (
    <>
      {rows.items.length > 0 && (
        <ol aria-label={label} className={commerce.list}>
          {rows.items.map((row, index) => (
            <li key={row.key} className={commerce.item}>
              <div role="group" aria-label={`${label} ${index + 1}`} className={commerce.fields}>
                {children(row, index)}
              </div>
              <div>
                <Button aria-label={t("removeRow", { label, number: index + 1 })} onPress={() => rows.remove(index)}>
                  {t("remove")}
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {rows.items.length < most && (
        <div>
          <Button variant="outline" onPress={() => rows.add(fresh())}>
            {add}
          </Button>
        </div>
      )}
    </>
  );
}

const start: JupasPlan["scenarios"][number]["grades"] = (["chinese", "english", "mathematics", "citizenship"] as const).map((subject) => ({ subject, level: subject === "citizenship" ? "1" : "4", name: null }));

/** Counts made-up grades with the saved rule, to compare with an example on the official site. */
function TryRule({ path, code }: { path: `/${string}`; code: string }) {
  const t = useTranslations("jupasData");
  const locale = useLocale();
  const [grades, setGrades] = useState(start);
  const [result, setResult] = useState<{ of: typeof grades; item: Comparison["items"][number] } | null>(null);
  const request = useRequest();
  const run = async () => {
    const reply = await request.send({ method: "POST", path: withQuery(`${path}/check`, { locale }), body: { code, grades }, reply: checkProgrammeResponseSchema, isKeyed: true });
    if (reply?.ok) setResult({ of: grades, item: reply.data });
  };
  return (
    <div role="group" aria-label={t("try")} className={commerce.box}>
      <h3>{t("try")}</h3>
      <p className={commerce.note}>{t("tryHelp")}</p>
      <GradeFields grades={grades} onChange={setGrades} />
      <FormProblem failure={request.failure} waitSeconds={request.waitSeconds} />
      <div>
        <Button variant="outline" isBusy={request.isPending} isDisabled={request.waitSeconds > 0 || grades.some(({ level, name }) => level === null && !name?.trim())} onPress={() => void run()}>
          {t("tryNow")}
        </Button>
      </div>
      <div role="status">{result?.of === grades && <ComparisonResult item={result.item} grades={grades} />}</div>
    </div>
  );
}

/** What the second person compares with the official source. */
export function ProgrammeShown({ path, programme, onClose }: { path: `/${string}`; programme: ManagedProgramme; onClose: () => void }) {
  const t = useTranslations("jupasData");
  const j = useTranslations("jupas");
  const locale = useLocale();
  return (
    <div className={commerce.stack}>
      <p>
        <span lang="en">{programme.institution.en}</span> · <span lang="zh-HK">{programme.institution["zh-HK"]}</span> · {j(`areas.${programme.area}`)}
      </p>
      <h3>{j("requirements")}</h3>
      <ul className={commerce.plain}>
        {programme.requirements.map((requirement, index) => (
          <li key={index}>{requirementWords(j, (names) => shownList(locale, names), requirement)}</li>
        ))}
      </ul>
      <Rule programme={programme} />
      <h3>{j("earlierTitle")}</h3>
      <EarlierScores scores={programme.earlierScores} code={programme.code} />
      <OfficialSource source={programme.source} />
      <TryRule path={path} code={programme.code} />
      <div>
        <Button onPress={onClose}>{t("close")}</Button>
      </div>
    </div>
  );
}
