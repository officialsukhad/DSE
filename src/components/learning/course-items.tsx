"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { z } from "zod";
import { learningOptionsSchema } from "../../contracts/materials";
import type { Permission } from "../../contracts/permissions";
import { linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { OwnList, Said, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import styles from "../publishing/publishing.module.css";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { OwnCourse } from "./own-course";

/** What this site can do now. The server refuses the rest as well. */
export const useLearningOptions = () => useOwn("/learning-options", learningOptionsSchema).data;

type CourseItemsPageProps<Item> = {
  title: string;
  intro: string;
  permission: Permission;
  /** The list on the server, such as `/videos`. */
  path: `/${string}`;
  reply: z.ZodType<{ items: Item[]; nextCursor: string | null }>;
  none: string;
  /** More links beside the choice of a course. */
  links?: ReactNode;
  create: (courseId: string) => ReactNode;
  children: (item: Item) => ReactNode;
};

/** Everything of one kind that belongs to one of the tutor's courses. */
export function CourseItemsPage<Item>(props: CourseItemsPageProps<Item>) {
  return (
    <NeedsPermission anyOf={[props.permission]}>
      <StaffFrame title={props.title} intro={props.intro}>
        {props.links}
        <InCourse {...props} />
      </StaffFrame>
    </NeedsPermission>
  );
}

function InCourse<Item>({ path, reply, title, none, create, children }: CourseItemsPageProps<Item>) {
  const t = useTranslations();
  const [archived, setArchived] = useState(false);
  return (
    <OwnCourse
      beside={
        <Select
          label={t("publishing.show")}
          placeholder={t("publishing.choose")}
          options={[
            { id: "current", label: t("items.current") },
            { id: "archived", label: t("publishing.state.archived") },
          ]}
          value={archived ? "archived" : "current"}
          onChange={(key) => setArchived(key === "archived")}
        />
      }
    >
      {(courseId) => {
        const list = withQuery(path, { courseId, archived: archived ? "true" : undefined });
        return (
          <>
            <div key={courseId}>{create(courseId)}</div>
            <OwnList key={list} path={list} reply={reply} label={title} empty={archived ? t("items.noArchived") : none}>
              {children}
            </OwnList>
          </>
        );
      }}
    </OwnCourse>
  );
}

type NumberedItem = { latest: number | null; hasChanges: boolean; archived: boolean; updatedAt: string };

/** What a draft with numbered versions is at now. */
export function ItemState({ item: { latest, hasChanges, archived, updatedAt } }: { item: NumberedItem }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <div className={styles.row}>
      {archived && <StateBadge>{t("publishing.state.archived")}</StateBadge>}
      <StateBadge look={latest === null ? "wait" : "good"}>
        {latest === null ? t("items.notFinished") : t("items.version", { number: latest })}
      </StateBadge>
      {latest !== null && hasChanges && <StateBadge look="wait">{t("items.hasChanges")}</StateBadge>}
      <span className={styles.note}>{t("publishing.updated", { date: shownMoment(locale, updatedAt) })}</span>
    </div>
  );
}

type ActionReply = { version: number; courseId?: string; latest: number | null; hasChanges: boolean; archived: boolean };
type ItemActionsProps<Item extends ActionReply> = {
  item: Item;
  path: `/${string}`;
  reply: z.ZodType<Item>;
  /** Something typed is not saved. */
  isUnsaved: boolean;
  /** What finishing means, and what to do next, where that is not a lesson of a course. */
  intro?: string;
  finished?: (number: number) => string;
  /** What is still missing before the draft can be finished. */
  missing?: string | null;
  /** More about finishing, or a form that does it. */
  finish?: ReactNode;
  onChanged: (item: Item) => void;
  onOutdated: () => void;
};

/** Finishes the draft as the next version, puts the item away, and brings it back. */
export function ItemActions<Item extends ActionReply>({
  item,
  path,
  reply,
  isUnsaved,
  intro,
  finished,
  missing = null,
  finish,
  onChanged,
  onOutdated,
}: ItemActionsProps<Item>) {
  const t = useTranslations();
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [said, setSaid] = useState("");
  const [last, setLast] = useState("");
  const { version, latest, hasChanges, archived } = item;
  const canFinish = latest === null || hasChanges;
  const act = async (action: "finish" | "archive" | "unarchive") => {
    setSaid("");
    setLast(action);
    const result = await send({ method: "POST", path, body: { action, version }, reply, isKeyed: true });
    if (result?.ok) {
      onChanged(result.data);
      const number = result.data.latest ?? 1;
      setSaid(action === "finish" ? (finished?.(number) ?? t("items.finished", { number })) : t(`publishing.done.${action}`));
    } else if (result?.failure.code === "CONFLICT") onOutdated();
  };
  const isInUse = failure?.code === "ACTION_FORBIDDEN" && last === "archive";
  return (
    <section className={styles.section}>
      <h2>{t("items.finishTitle")}</h2>
      {!archived && (
        <>
          <p>{canFinish ? (intro ?? t("items.finishIntro")) : t("items.nothingToFinish", { number: latest })}</p>
          {isUnsaved && <p className={styles.note}>{t("publishing.saveFirst")}</p>}
          {canFinish && missing && <p className={styles.note}>{missing}</p>}
          {canFinish &&
            (finish ?? (
              <div>
                <Button variant="outline" isBusy={isPending} isDisabled={isUnsaved || missing !== null || waitSeconds > 0} onPress={() => void act("finish")}>
                  {t("items.finish", { number: (latest ?? 0) + 1 })}
                </Button>
              </div>
            ))}
        </>
      )}
      {isInUse ? (
        <p role="alert" className={`${styles.box} ${styles.warning}`}>
          {t("items.inUse")}
        </p>
      ) : (
        <FormProblem failure={failure} waitSeconds={waitSeconds} />
      )}
      <Said>{said}</Said>
      <div className={styles.row}>
        {item.courseId && <Link href={linkedPagePath(locale, "courseEditor", { courseId: item.courseId })}>{t("items.toCourse")}</Link>}
        <Button isBusy={isPending} isDisabled={isUnsaved || waitSeconds > 0} onPress={() => void act(archived ? "unarchive" : "archive")}>
          {t(archived ? "publishing.action.unarchive" : "publishing.action.archive")}
        </Button>
      </div>
    </section>
  );
}
