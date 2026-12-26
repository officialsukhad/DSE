"use client";

import { useLocale, useTranslations } from "next-intl";
import { flushSync } from "react-dom";
import { courseIncludes, courseLanguages, coursesResponseSchema, forms } from "../../contracts/catalogue";
import { contentListSchema, managedSubjectsResponseSchema } from "../../contracts/publishing";
import { availableMaterialsSchema } from "../../contracts/materials";
import { useOwn } from "../account/use-own";
import { offeredIncludes, offeredTypes } from "../catalogue/offered";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { LessonMaterials, materialFor, withMaterial } from "../learning/lesson-materials";
import type { CourseForm } from "./course-draft";
import { ArtworkField, BothField, choicesOf, PickSeveral, SlugField } from "./fields";
import { shownIn, type ModuleForm } from "./form-values";
import { moved, OrderedList } from "./ordered-list";
import { addButtonId, focusField } from "./problem-list";
import styles from "./publishing.module.css";
import { useAll } from "./use-all";

type PartProps = { form: CourseForm; change: (part: Partial<CourseForm>) => void };

const nothing = { en: "", "zh-HK": "" };
const maximum = { objectives: 20, modules: 100, lessons: 200, faqs: 30, tutors: 10, bundledCourses: 20 };

/** The subjects a course can have. The one it has now stays, even when hidden since. */
export function useSubjectChoices(current: string) {
  const locale = useLocale();
  const { data, failure } = useOwn("/admin/subjects", managedSubjectsResponseSchema);
  const subjects = data?.items.filter(({ key, hidden }) => !hidden || key === current) ?? [];
  return { choices: subjects.map(({ key, name }) => ({ id: key, label: shownIn(locale, name) })), hasFailed: failure !== null };
}

export function SubjectField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useTranslations();
  const { choices, hasFailed } = useSubjectChoices(value);
  return (
    <Select
      name="subject"
      label={t("courseEditor.field.subject")}
      placeholder={t("publishing.choose")}
      {...(hasFailed && { help: t("publishing.choicesFailed") })}
      options={choices}
      value={value || null}
      onChange={(key) => key !== null && onChange(String(key))}
    />
  );
}

export function TypeField({ value, onChange }: { value: CourseForm["type"]; onChange: (value: CourseForm["type"]) => void }) {
  const t = useTranslations();
  return (
    <Select
      name="type"
      label={t("courseEditor.field.type")}
      placeholder={t("publishing.choose")}
      options={choicesOf(offeredTypes(value), (type) => t(`course.type.${type}`))}
      value={value}
      onChange={(key) => onChange(key as CourseForm["type"])}
    />
  );
}

export function BasicsPart({ form, change, slugFixed }: PartProps & { slugFixed: boolean }) {
  const t = useTranslations("courseEditor");
  const c = useTranslations("course");
  const choose = useTranslations("publishing")("choose");
  const locale = useLocale();
  const tutors = useAll("/site-content/tutors", contentListSchema);
  const isBundle = form.type === "bundle";
  const courses = useAll(isBundle ? withQuery("/courses", { locale }) : null, coursesResponseSchema);
  const languages = choicesOf(courseLanguages, (language) => c(`language.${language}`));
  return (
    <div className={styles.stack}>
      <BothField name="title" label={t("field.title")} value={form.title} onChange={(title) => change({ title })} />
      <div className={styles.pair}>
        <TypeField value={form.type} onChange={(type) => change({ type })} />
        <SubjectField value={form.subject} onChange={(subject) => change({ subject })} />
      </div>
      {isBundle && (
        <PickSeveral
          name="bundledCourses"
          label={t("field.bundledCourses")}
          help={t("bundleHelp")}
          choices={courses.items?.filter(({ type }) => type !== "bundle").map(({ id, title }) => ({ id, label: title })) ?? null}
          hasFailed={courses.hasFailed}
          maximum={maximum.bundledCourses}
          value={form.bundledCourses}
          onChange={(bundledCourses) => change({ bundledCourses })}
        />
      )}
      <SlugField value={form.slug} isFixed={slugFixed} onChange={(slug) => change({ slug })} />
      <div className={styles.pair}>
        <TextField
          name="price"
          inputMode="decimal"
          label={t("field.price")}
          help={t("priceHelp")}
          value={form.price}
          onChange={(price) => change({ price })}
        />
        <TextField
          name="accessDays"
          inputMode="numeric"
          label={t("field.accessDays")}
          help={t("accessHelp")}
          value={form.accessDays}
          onChange={(accessDays) => change({ accessDays })}
        />
      </div>
      <CheckboxGroup
        name="forms"
        label={t("field.forms")}
        options={choicesOf(forms, (id) => c(`form.${id}`))}
        value={form.forms}
        onChange={(chosen) => change({ forms: forms.filter((id) => chosen.includes(id)) })}
      />
      <TextField
        name="examYear"
        inputMode="numeric"
        label={t("field.examYear")}
        help={t("examYearHelp")}
        value={form.examYear}
        onChange={(examYear) => change({ examYear })}
      />
      <div className={styles.pair}>
        {(["teachingLanguage", "examLanguage"] as const).map((name) => (
          <Select
            key={name}
            name={name}
            label={t(`field.${name}`)}
            placeholder={choose}
            options={languages}
            value={form[name]}
            onChange={(key) => change({ [name]: key as CourseForm[typeof name] })}
          />
        ))}
      </div>
      <PickSeveral
        name="tutors"
        label={t("field.tutors")}
        help={t("tutorsHelp")}
        choices={
          // Someone who edits profiles too also gets those that visitors cannot see.
          tutors.items
            ?.filter(({ live }) => live?.state === "published")
            .map(({ id, title }) => ({ id, label: shownIn(locale, title) })) ?? null
        }
        hasFailed={tutors.hasFailed}
        maximum={maximum.tutors}
        value={form.tutors}
        onChange={(chosen) => change({ tutors: chosen })}
      />
      <CheckboxGroup
        name="includes"
        label={t("field.includes")}
        options={choicesOf(offeredIncludes(form.includes), (id) => c(`includes.${id}`))}
        value={form.includes}
        onChange={(chosen) => change({ includes: courseIncludes.filter((id) => chosen.includes(id)) })}
      />
      <ArtworkField value={form.artwork} onChange={(artwork) => change({ artwork })} />
    </div>
  );
}

const replaced = <Item,>(items: readonly Item[], index: number, item: Item) =>
  items.map((old, position) => (position === index ? item : old));
const without = <Item,>(items: readonly Item[], index: number) => items.filter((_, position) => position !== index);

type AddButtonProps = { label: string; isFull: boolean; onAdd: () => void; /** The first field of the new item. */ field: string };

function AddButton({ label, isFull, onAdd, field }: AddButtonProps) {
  return (
    <div>
      <Button
        id={addButtonId(field.split(".", field.includes("lessons") ? 3 : 1).join("."))}
        variant="outline"
        isDisabled={isFull}
        onPress={() => {
          flushSync(onAdd);
          focusField(field);
        }}
      >
        {label}
      </Button>
    </div>
  );
}

export function TextPart({ form, change }: PartProps) {
  const t = useTranslations("courseEditor");
  const { objectives } = form;
  return (
    <div className={styles.stack}>
      <BothField
        name="summary"
        label={t("field.summary")}
        help={t("summaryHelp")}
        rows={3}
        value={form.summary}
        onChange={(summary) => change({ summary })}
      />
      <BothField
        name="description"
        label={t("field.description")}
        isLong
        value={form.description}
        onChange={(description) => change({ description })}
      />
      <section className={styles.section}>
        <h2>{t("field.objectives")}</h2>
        <OrderedList
          label={t("field.objectives")}
          items={objectives.map((objective, index) => {
            const name = t("objective", { number: index + 1 });
            return {
              key: String(index),
              name,
              content: (
                <BothField
                  name={`objectives.${index}`}
                  label={name}
                  value={objective}
                  onChange={(value) => change({ objectives: replaced(objectives, index, value) })}
                />
              ),
            };
          })}
          onMove={(from, to) => change({ objectives: moved(objectives, from, to) })}
          onRemove={(index) => change({ objectives: without(objectives, index) })}
        />
        <AddButton
          label={t("addObjective")}
          isFull={objectives.length >= maximum.objectives}
          onAdd={() => change({ objectives: [...objectives, nothing] })}
          field={`objectives.${objectives.length}.en`}
        />
      </section>
    </div>
  );
}

type OutlinePartProps = PartProps & {
  courseId: string;
  /** The chapter whose lessons are on the page. Only one is, because a course can have thousands of fields. */
  openModule: string | null;
  onOpenModule: (id: string | null) => void;
};

export function OutlinePart({ courseId, form, change, openModule, onOpenModule }: OutlinePartProps) {
  const t = useTranslations("courseEditor");
  const c = useTranslations("course");
  const locale = useLocale();
  const { modules } = form;
  const set = (index: number, module: ModuleForm) => change({ modules: replaced(modules, index, module) });
  return (
    <div className={styles.stack}>
      {form.type === "bundle" && <p>{t("bundleOnly")}</p>}
      <OrderedList
        label={t("field.modules")}
        items={modules.map((module, index) => {
          const title = shownIn(locale, module.title);
          const name = title ? t("moduleNamed", { number: index + 1, title }) : t("module", { number: index + 1 });
          const isOpen = openModule === module.id;
          return {
            key: module.id,
            name,
            content: (
              <>
                <h2>{name}</h2>
                <BothField
                  name={`modules.${index}.title`}
                  label={t("field.title")}
                  value={module.title}
                  onChange={(value) => set(index, { ...module, title: value })}
                />
                <div className={styles.row}>
                  <Button
                    variant="outline"
                    aria-expanded={isOpen}
                    onPress={() => onOpenModule(isOpen ? null : module.id)}
                    {...(!isOpen && { "aria-label": t("openModule", { name }) })}
                  >
                    {isOpen ? t("closeModule") : t("field.lessons")}
                  </Button>
                  <span className={styles.note}>{c("lessons", { count: module.lessons.length })}</span>
                </div>
                {isOpen && (
                  <Lessons
                    courseId={courseId}
                    place={`modules.${index}`}
                    module={module}
                    modules={modules}
                    onChange={(changed) => set(index, changed)}
                    onChangeAll={(changed) => change({ modules: changed })}
                  />
                )}
              </>
            ),
          };
        })}
        onMove={(from, to) => change({ modules: moved(modules, from, to) })}
        onRemove={(index) => change({ modules: without(modules, index) })}
      />
      <AddButton
        label={t("addModule")}
        isFull={modules.length >= maximum.modules}
        onAdd={() => {
          const id = crypto.randomUUID();
          change({ modules: [...modules, { id, title: nothing, lessons: [] }] });
          onOpenModule(id);
        }}
        field={`modules.${modules.length}.title.en`}
      />
    </div>
  );
}

type LessonsProps = {
  courseId: string;
  place: string;
  module: ModuleForm;
  /** All of the course, because an item has the same version in every lesson. */
  modules: readonly ModuleForm[];
  onChange: (module: ModuleForm) => void;
  onChangeAll: (modules: ModuleForm[]) => void;
};

function Lessons({ courseId, place, module, modules, onChange, onChangeAll }: LessonsProps) {
  const t = useTranslations("courseEditor");
  const available = useOwn(`/managed-courses/${encodeURIComponent(courseId)}/materials`, availableMaterialsSchema);
  const { lessons } = module;
  return (
    <>
      <OrderedList
        label={t("field.lessons")}
        items={lessons.map((lesson, index) => {
          const name = t("lesson", { number: index + 1 });
          const set = (part: Partial<typeof lesson>) =>
            onChange({ ...module, lessons: replaced(lessons, index, { ...lesson, ...part }) });
          return {
            key: lesson.id,
            name,
            content: (
              <>
                <h3>{name}</h3>
                <BothField
                  name={`${place}.lessons.${index}.title`}
                  label={t("field.title")}
                  value={lesson.title}
                  onChange={(title) => set({ title })}
                />
                <TextField
                  name={`${place}.lessons.${index}.minutes`}
                  inputMode="numeric"
                  label={t("field.minutes")}
                  help={t("minutesHelp")}
                  value={lesson.minutes}
                  onChange={(minutes) => set({ minutes })}
                />
                <LessonMaterials
                  name={`${place}.lessons.${index}.materials`}
                  lesson={name}
                  materials={lesson.materials ?? []}
                  available={available.data?.items ?? null}
                  hasFailed={available.failure !== null}
                  onRetry={() => void available.reload()}
                  onAdd={(item) => {
                    const added = materialFor(modules, item);
                    if (added) set({ materials: [...(lesson.materials ?? []), added] });
                  }}
                  onRemove={(id) => set({ materials: (lesson.materials ?? []).filter((material) => material.id !== id) })}
                  onChange={(material) => onChangeAll(withMaterial(modules, material))}
                />
              </>
            ),
          };
        })}
        onMove={(from, to) => onChange({ ...module, lessons: moved(lessons, from, to) })}
        onRemove={(index) => onChange({ ...module, lessons: without(lessons, index) })}
      />
      <AddButton
        label={t("addLesson")}
        isFull={lessons.length >= maximum.lessons}
        onAdd={() =>
          onChange({ ...module, lessons: [...lessons, { id: crypto.randomUUID(), title: nothing, minutes: "" }] })
        }
        field={`${place}.lessons.${lessons.length}.title.en`}
      />
    </>
  );
}

export function QuestionsPart({ form, change }: PartProps) {
  const t = useTranslations("courseEditor");
  const { faqs } = form;
  return (
    <div className={styles.stack}>
      <OrderedList
        label={t("field.faqs")}
        items={faqs.map((faq, index) => {
          const name = t("faq", { number: index + 1 });
          return {
            key: String(index),
            name,
            content: (
              <>
                <h2>{name}</h2>
                {(["question", "answer"] as const).map((part) => (
                  <BothField
                    key={part}
                    name={`faqs.${index}.${part}`}
                    label={t(`field.${part}`)}
                    {...(part === "answer" && { rows: 4 })}
                    value={faq[part]}
                    onChange={(value) => change({ faqs: replaced(faqs, index, { ...faq, [part]: value }) })}
                  />
                ))}
              </>
            ),
          };
        })}
        onMove={(from, to) => change({ faqs: moved(faqs, from, to) })}
        onRemove={(index) => change({ faqs: without(faqs, index) })}
      />
      <AddButton
        label={t("addFaq")}
        isFull={faqs.length >= maximum.faqs}
        onAdd={() => change({ faqs: [...faqs, { question: nothing, answer: nothing }] })}
        field={`faqs.${faqs.length}.question.en`}
      />
    </div>
  );
}
