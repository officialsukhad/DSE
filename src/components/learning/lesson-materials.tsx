"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { AvailableMaterials, Material } from "../../contracts/materials";
import { linkedPagePath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { shownIn, type ModuleForm } from "../publishing/form-values";
import styles from "../publishing/publishing.module.css";

type Item = AvailableMaterials["items"][number];
const most = 20;

/** A course version has one number of each item, and one choice about downloading. So both change in every lesson that has it. */
export const withMaterial = (modules: readonly ModuleForm[], changed: Material): ModuleForm[] =>
  modules.map((module) => ({
    ...module,
    lessons: module.lessons.map((lesson) =>
      lesson.materials?.some(({ id }) => id === changed.id)
        ? { ...lesson, materials: lesson.materials.map((material) => (material.id === changed.id ? changed : material)) }
        : lesson,
    ),
  }));

/** What to put in a lesson for an item: the same as in the other lessons, or its newest version. */
export function materialFor(modules: readonly ModuleForm[], { kind, id, latest }: Item): Material | null {
  const used = modules.flatMap(({ lessons }) => lessons.flatMap(({ materials }) => materials ?? [])).find((material) => material.id === id);
  if (used) return used;
  if (kind === "video") return { kind, id };
  if (latest === null) return null;
  return kind === "document" ? { kind, id, number: latest, canDownload: false } : { kind, id, number: latest };
}

function materialPath(locale: Locale, { kind, id }: Material): string {
  switch (kind) {
    case "video":
      return linkedPagePath(locale, "tutorVideo", { videoId: id });
    case "document":
      return linkedPagePath(locale, "tutorDocument", { documentId: id });
    case "test":
      return linkedPagePath(locale, "tutorTest", { testId: id });
    case "task":
      return linkedPagePath(locale, "tutorTask", { taskId: id });
  }
}

type LessonMaterialsProps = {
  /** The place in the draft, such as `modules.0.lessons.1.materials`. */
  name: string;
  /** Such as "Lesson 2". */
  lesson: string;
  materials: readonly Material[];
  /** Null while it is loading. */
  available: readonly Item[] | null;
  hasFailed: boolean;
  onRetry: () => void;
  onAdd: (item: Item) => void;
  onRemove: (id: string) => void;
  onChange: (material: Material) => void;
};

/** The video, notes, tests and tasks of one lesson. */
export function LessonMaterials({ name, lesson, materials, available, hasFailed, onRetry, onAdd, onRemove, onChange }: LessonMaterialsProps) {
  const t = useTranslations();
  const locale = useLocale();
  const titleOf = (id: string) => {
    const title = available?.find((item) => item.id === id)?.title;
    return title ? shownIn(locale, title) : available ? t("materials.gone") : "…";
  };
  const hasVideo = materials.some(({ kind }) => kind === "video");
  const choices =
    available?.filter(({ id, kind, isReady }) => isReady && !(kind === "video" && hasVideo) && !materials.some((material) => material.id === id)) ?? [];
  const waiting = available?.filter(({ isReady }) => !isReady).length ?? 0;
  return (
    <div role="group" aria-label={`${lesson}, ${t("courseEditor.field.materials")}`} className={styles.stack}>
      <strong>{t("courseEditor.field.materials")}</strong>
      {materials.length > 0 && (
        <ul className={styles.list}>
          {materials.map((material) => {
            const title = titleOf(material.id);
            const latest = available?.find(({ id }) => id === material.id)?.latest ?? null;
            return (
              <li key={material.id} className={styles.item}>
                <div className={styles.itemText}>
                  <span className={styles.note}>{t(`materials.kind.${material.kind}`)}</span>
                  <Link href={materialPath(locale, material)}>{title}</Link>
                  {material.kind === "document" && (
                    <Checkbox label={t("materials.canDownload")} isSelected={material.canDownload} onChange={(canDownload) => onChange({ ...material, canDownload })} />
                  )}
                </div>
                {material.kind !== "video" &&
                  (latest !== null && latest > 1 ? (
                    <Select
                      label={t("materials.version")}
                      placeholder={t("publishing.choose")}
                      {...(latest > material.number && { help: t("materials.newer", { number: latest }) })}
                      options={Array.from({ length: latest }, (_, index) => ({ id: String(latest - index), label: t("items.version", { number: latest - index }) }))}
                      value={String(material.number)}
                      onChange={(key) => onChange({ ...material, number: Number(key) })}
                    />
                  ) : (
                    <span className={styles.note}>{t("items.version", { number: material.number })}</span>
                  ))}
                <Button variant="outline" aria-label={t("publishing.removeNamed", { name: title })} onPress={() => onRemove(material.id)}>
                  <span aria-hidden="true">×</span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {hasFailed ? (
        <div className={styles.row}>
          <p>{t("materials.failed")}</p>
          <Button variant="outline" onPress={onRetry}>
            {t("action.tryAgain")}
          </Button>
        </div>
      ) : (
        <Select
          key={materials.length}
          name={name}
          label={t("materials.add")}
          placeholder={t(choices.length > 0 ? "publishing.choose" : "materials.nothing")}
          help={waiting > 0 ? t("materials.waiting", { count: waiting }) : t("materials.help")}
          isDisabled={materials.length >= most || choices.length === 0}
          options={choices.map(({ id, kind, title }) => ({ id, label: `${t(`materials.kind.${kind}`)}: ${shownIn(locale, title)}` }))}
          value={null}
          onChange={(key) => {
            const item = choices.find(({ id }) => id === key);
            if (item) onAdd(item);
          }}
        />
      )}
    </div>
  );
}
