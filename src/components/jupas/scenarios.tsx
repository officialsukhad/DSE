"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { dseSubjects, jupasPlanSchema, type DseSubject, type JupasPlan } from "../../contracts/jupas";
import { dseLevels, type DseLevel } from "../../contracts/planner";
import commerce from "../commerce/commerce.module.css";
import { Confirm, Said } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { cleanWords } from "../learning/words";
import { errorsOfInput } from "../operations/errors";
import type { JupasPlanWork } from "./use-plan";

type Scenario = JupasPlan["scenarios"][number];
const most = 5;
const mostGrades = 12;
/** Their own scales are never counted, so they have a name and no level. */
export const named: readonly DseSubject[] = ["appliedLearning", "otherLanguage"];

/** Sets of grades to try out. They are the student's own guesses, and only they can read them. */
export function Scenarios({ work, plan }: { work: JupasPlanWork; plan: JupasPlan }) {
  const t = useTranslations("jupas");
  const [open, setOpen] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const { scenarios } = plan;
  const remove = async (id: string) => {
    if (await work.change((newest) => ({ scenarios: newest.scenarios.filter((one) => one.id !== id) }))) setSaid(t("scenarioRemoved"));
  };
  return (
    <div className={commerce.stack}>
      <p>{t("gradesIntro")}</p>
      <Said>{said}</Said>
      {scenarios.length === 0 && open === null && <p>{t("noScenario")}</p>}
      <ul aria-label={t("grades")} className={commerce.list}>
        {scenarios.map((scenario) => (
          <li key={scenario.id} className={commerce.item}>
            {open === scenario.id ? (
              <ScenarioForm
                start={scenario}
                work={work}
                onClose={(isSaved) => {
                  setOpen(null);
                  if (isSaved) setSaid(t("scenarioSaved"));
                }}
              />
            ) : (
              <>
                <h3>{scenario.name}</h3>
                <p>{scenario.grades.map(({ subject, level, name }) => (name ? `${t(`subjects.${subject}`)}: ${name}` : `${t(`subjects.${subject}`)} ${subject === "citizenship" ? t(level === "U" ? "notAttained" : "attained") : level}`)).join(" · ") || t("noGrades")}</p>
                <div className={commerce.row}>
                  <Button variant="outline" aria-label={`${t("changeScenario")}: ${scenario.name}`} onPress={() => setOpen(scenario.id)}>
                    {t("changeScenario")}
                  </Button>
                  <Confirm label={t("removeScenario")} question={t("removeScenarioQuestion", { name: scenario.name })} yes={t("removeScenario")} no={t("keepIt")} isBusy={work.request.isPending} onYes={() => void remove(scenario.id)} />
                </div>
              </>
            )}
          </li>
        ))}
        {open === "new" && (
          <li className={commerce.item}>
            <ScenarioForm
              start={null}
              work={work}
              onClose={(isSaved) => {
                setOpen(null);
                if (isSaved) setSaid(t("scenarioSaved"));
              }}
            />
          </li>
        )}
      </ul>
      {open === null && scenarios.length < most && (
        <div>
          <Button variant={scenarios.length === 0 ? "primary" : "outline"} onPress={() => setOpen("new")}>
            {t("newScenario")}
          </Button>
        </div>
      )}
      {scenarios.length >= most && <p className={commerce.note}>{t("mostScenarios", { count: most })}</p>}
    </div>
  );
}

const usual: Scenario["grades"] = (["chinese", "english", "mathematics", "citizenship"] as const).map((subject) => ({ subject, level: subject === "citizenship" ? "1" : "3", name: null }));

function ScenarioForm({ start, work, onClose }: { start: Scenario | null; work: JupasPlanWork; onClose: (isSaved: boolean) => void }) {
  const t = useTranslations("jupas");
  const all = useTranslations();
  const [id] = useState(() => start?.id ?? crypto.randomUUID());
  const { values, change, reset } = useFormDraft(`scenario ${start?.id ?? "new"}`, { name: start?.name ?? "", grades: start?.grades ?? usual });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const scenario = { id, name: cleanWords(values.name), grades: values.grades.map((grade) => ({ ...grade, name: grade.name === null ? null : cleanWords(grade.name) })) };
    const checked = jupasPlanSchema.shape.scenarios.safeParse([scenario]);
    setErrors(checked.success ? {} : Object.fromEntries(Object.entries(errorsOfInput(all, checked.error, [scenario])).map(([path, words]) => [path.replace(/^0\./, ""), words])));
    if (!checked.success) return;
    const isSaved = await work.change(({ scenarios }) => ({ scenarios: scenarios.some((one) => one.id === id) ? scenarios.map((one) => (one.id === id ? scenario : one)) : [...scenarios, scenario] }));
    if (!isSaved) return;
    reset();
    onClose(true);
  };
  return (
    <Form
      errors={errors}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <TextField name="name" label={t("scenarioName")} help={t("scenarioNameHelp")} maxLength={60} value={values.name} onChange={(name) => change({ name })} />
      <GradeFields grades={values.grades} onChange={(grades) => change({ grades })} />
      <div className={commerce.row}>
        <Button type="submit" variant="primary" isBusy={work.request.isPending} isDisabled={work.request.waitSeconds > 0}>
          {t("saveScenario")}
        </Button>
        <Button
          onPress={() => {
            reset();
            onClose(false);
          }}
        >
          {all("action.cancel")}
        </Button>
      </div>
    </Form>
  );
}

/** One line for each subject. Staff use it as well, to try a rule. */
export function GradeFields({ grades, onChange }: { grades: Scenario["grades"]; onChange: (grades: Scenario["grades"]) => void }) {
  const t = useTranslations("jupas");
  const edit = (index: number, part: Partial<Scenario["grades"][number]>) => onChange(grades.map((grade, at) => (at === index ? { ...grade, ...part } : grade)));
  // A student may take more than one Applied Learning course, and every other subject once.
  const left = dseSubjects.filter((subject) => named.includes(subject) || !grades.some((grade) => grade.subject === subject));
  return (
    <>
      <ul aria-label={t("gradeList")} className={commerce.plain}>
        {grades.map(({ subject, level, name }, index) => {
          const subjectName = t(`subjects.${subject}`);
          return (
            <li key={`${subject} ${index}`} className={commerce.filters}>
              {named.includes(subject) ? (
                <TextField name={`grades.${index}.name`} label={subjectName} help={t("notCounted")} maxLength={100} value={name ?? ""} onChange={(next) => edit(index, { name: next })} />
              ) : (
                <Select
                  name={`grades.${index}.level`}
                  label={subjectName}
                  placeholder={subjectName}
                  options={subject === "citizenship" ? [{ id: "1", label: t("attained") }, { id: "U", label: t("notAttained") }] : [...dseLevels].reverse().map((id) => ({ id, label: id === "U" ? t("unclassified") : id }))}
                  value={level}
                  onChange={(next) => edit(index, { level: next as DseLevel })}
                />
              )}
              <Button aria-label={`${t("removeSubject")}: ${subjectName}`} onPress={() => onChange(grades.filter((_, at) => at !== index))}>
                {t("removeSubject")}
              </Button>
            </li>
          );
        })}
      </ul>
      {grades.length < mostGrades && (
        <Select
          label={t("addSubject")}
          placeholder={t("chooseSubject")}
          options={left.map((id) => ({ id, label: t(`subjects.${id}`) }))}
          value={null}
          onChange={(id) => {
            const subject = id as DseSubject | null;
            if (subject) onChange([...grades, { subject, level: named.includes(subject) ? null : subject === "citizenship" ? "1" : "3", name: named.includes(subject) ? "" : null }]);
          }}
        />
      )}
    </>
  );
}
