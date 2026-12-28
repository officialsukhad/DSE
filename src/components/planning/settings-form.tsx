"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { forms } from "../../contracts/catalogue";
import { dseLevels, studyPlanSchema, type StudyPlan } from "../../contracts/planner";
import commerce from "../commerce/commerce.module.css";
import { Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { useDraft } from "../publishing/use-draft";
import { focusField } from "../publishing/problem-list";
import { weekdayName, weekOf } from "./days";
import { planFormOf, planRequestOf, type PlanForm } from "./plan-form";
import styles from "./planner.module.css";
import { useSubjects } from "./use-subjects";

const mostSubjects = 8;
const noTarget = "none";

type SettingsFormProps = { plan: StudyPlan; onSaved: (plan: StudyPlan) => void; onOutdated: () => void; onClose?: () => void };

/** What a plan is made from. The target grade is the student's own wish, and nothing here says that it will be reached. */
export function SettingsForm({ plan, onSaved, onOutdated, onClose }: SettingsFormProps) {
  const t = useTranslations("planner");
  const all = useTranslations();
  const locale = useLocale();
  const subjects = useSubjects();
  const work = useDraft<PlanForm>("study plan", plan.version, planFormOf(plan));
  const { form, change } = work;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useRequest();
  const thisYear = Number(plan.today.slice(0, 4));
  const years = Array.from({ length: 5 }, (_, index) => thisYear + index).filter((year) => year >= 2027 && year <= 2040);
  if (form.examYear && !years.includes(Number(form.examYear))) years.unshift(Number(form.examYear));

  const save = async () => {
    const checked = planRequestOf(form, plan.version);
    if ("problems" in checked) {
      const wording = Object.fromEntries(
        Object.entries(checked.problems).map(([name, problem]) => [
          name,
          problem.code === "required" ? all("form.required") : problem.code === "outOfRange" ? all("form.outOfRange", { min: problem.min, max: problem.max }) : t(`problem.${problem.code}`),
        ]),
      );
      setErrors(wording);
      return focusField(Object.keys(wording)[0]!);
    }
    setErrors({});
    const result = await request.send({ method: "PUT", path: "/study-plan", body: checked.body, reply: studyPlanSchema });
    if (!result) return;
    if (result.ok) {
      work.drop();
      return onSaved(result.data);
    }
    if (result.failure.code === "CONFLICT") onOutdated();
  };
  const edit = (subject: string, part: Partial<PlanForm["subjects"][number]>) =>
    change({ subjects: form.subjects.map((one) => (one.subject === subject ? { ...one, ...part } : one)) });
  const free = subjects.every([]).filter(({ id }) => !form.subjects.some(({ subject }) => subject === id));
  return (
    <KeptForm
      work={work}
      request={{ ...request, isGone: false, save: async () => save() }}
      errors={errors}
      label={t("saveSettings")}
      onSave={() => void save()}
      {...(onClose && { onClose })}
      other={plan.settings && <p>{plan.settings.subjects.map(({ subject }) => subjects.nameOf(subject)).join(" · ")}</p>}
    >
      <Section title={t("aboutYou")}>
        <div className={commerce.fields}>
          <Select name="examYear" label={t("examYear")} placeholder={t("choose")} options={years.map((year) => ({ id: String(year), label: String(year) }))} value={form.examYear || null} onChange={(year) => change({ examYear: String(year) })} />
          <Select name="form" label={t("form")} placeholder={t("choose")} options={forms.map((id) => ({ id, label: all(`course.form.${id}`) }))} value={form.form || null} onChange={(id) => change({ form: id as PlanForm["form"] })} />
        </div>
      </Section>
      <Section title={t("subjects")}>
        <p className={commerce.note}>{t("targetHelp")}</p>
        <ul className={commerce.list}>
          {form.subjects.map(({ subject, target, weakTopics }) => {
            const name = subjects.nameOf(subject);
            return (
              <li key={subject} className={commerce.item}>
                <strong>{name}</strong>
                <div className={commerce.fields}>
                  <Select
                    name={`target.${subject}`}
                    label={t("targetOf", { subject: name })}
                    placeholder={t("choose")}
                    options={[{ id: noTarget, label: t("noTarget") }, ...dseLevels.map((id) => ({ id, label: id }))]}
                    value={target || noTarget}
                    onChange={(id) => edit(subject, { target: id === noTarget ? "" : (id as PlanForm["subjects"][number]["target"]) })}
                  />
                  <TextField name={`weakTopics.${subject}`} rows={3} label={t("weakTopicsOf", { subject: name })} optional={all("form.optional")} help={t("weakTopicsHelp")} value={weakTopics} onChange={(text) => edit(subject, { weakTopics: text })} />
                </div>
                <div>
                  <Button aria-label={t("removeSubject", { subject: name })} onPress={() => change({ subjects: form.subjects.filter((one) => one.subject !== subject) })}>
                    {t("remove")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        {form.subjects.length < mostSubjects && (
          <Select
            name="addSubject"
            label={t("addSubject")}
            placeholder={t("choose")}
            {...(subjects.hasFailed && { help: t("subjectsFailed") })}
            options={free}
            value={null}
            onChange={(id) => id !== null && change({ subjects: [...form.subjects, { subject: String(id), target: "", weakTopics: "" }] })}
          />
        )}
      </Section>
      <Section title={t("timeTitle")}>
        <p className={commerce.note}>{t("timeHelp")}</p>
        <div className={styles.weekdays}>
          {weekOf(plan.today).map((day, index) => (
            <TextField
              key={index}
              name={`weekday.${index}`}
              inputMode="numeric"
              label={weekdayName(locale, day, "long")}
              value={form.weekdayMinutes[index]!}
              onChange={(text) => change({ weekdayMinutes: form.weekdayMinutes.map((before, other) => (other === index ? text : before)) })}
            />
          ))}
        </div>
        <div className={commerce.fields}>
          <TextField name="sessionMinutes" inputMode="numeric" label={t("sessionMinutes")} value={form.sessionMinutes} onChange={(sessionMinutes) => change({ sessionMinutes })} />
          <TextField name="breakMinutes" inputMode="numeric" label={t("breakMinutes")} value={form.breakMinutes} onChange={(breakMinutes) => change({ breakMinutes })} />
          <TextField name="weeklyGoalMinutes" inputMode="numeric" label={t("weeklyGoal")} optional={all("form.optional")} value={form.weeklyGoalMinutes} onChange={(weeklyGoalMinutes) => change({ weeklyGoalMinutes })} />
        </div>
      </Section>
      <Section title={t("reminders")}>
        <Checkbox label={t("daily")} isSelected={form.hasDaily} onChange={(hasDaily) => change({ hasDaily })} />
        {form.hasDaily && <TextField name="dailyAt" type="time" label={t("dailyAt")} value={form.dailyAt} onChange={(dailyAt) => change({ dailyAt })} />}
        <Checkbox label={t("weekly")} isSelected={form.weekly} onChange={(weekly) => change({ weekly })} />
      </Section>
    </KeptForm>
  );
}
