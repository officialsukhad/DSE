"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { writtenWorkSchema } from "../../contracts/marking";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Section, StateBadge } from "../commerce/parts";
import { unsavedOf } from "./draft-keeper";
import question from "./question.module.css";
import { StudentFrame } from "./student-frame";
import { Compare } from "./work-versions";
import { textOf } from "./writing";
import { WritingCount } from "./writing-count";

/** The student's own words, after the task closed to them. */
export function ClosedWork({ taskId }: { taskId: string }) {
  const t = useTranslations("work");
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery(`/written-work/${encodeURIComponent(taskId)}`, { locale }), writtenWorkSchema);
  const [unsaved] = useState(() => unsavedOf(taskId));
  const kind = data?.kind ?? "essay";
  const list = { href: destinationPath(locale, "student", kind === "essay" ? "writingStudio" : "assignments"), label: t(`back.${kind}`) };
  const isNothing = failure?.code === "NOT_FOUND" && unsaved !== null;
  return (
    <StudentFrame
      title={data?.title ?? t("title")}
      back={list}
      gone={{ title: t("gone"), message: t("goneHelp"), ...list }}
      isLoading={!data && !failure}
      failure={isNothing ? null : failure}
      onRetry={() => void reload()}
    >
      {unsaved && <NotKept writing={unsaved} />}
      {data && (
        <>
          <p>{t("closed")}</p>
          {(data.draft.paragraphs.length > 0 || data.draft.plan) && (
            <Section title={t("lastDraft")}>
              {data.savedAt && <p className={commerce.note}>{t("savedAt", { time: shownMoment(locale, data.savedAt) })}</p>}
              {data.draft.plan && (
                <div className={question.answer}>
                  <strong>{t("plan")}</strong>
                  <p className={question.words}>{data.draft.plan}</p>
                </div>
              )}
              <Text text={textOf(data.draft.paragraphs)} />
            </Section>
          )}
          {data.versions.length > 0 && (
            <Section title={t("versions")}>
              <ol className={commerce.list}>
                {data.versions.map(({ number, submittedAt, isLate, paragraphs }, index) => (
                  <li key={number}>
                    <details className={commerce.fold} open={index === 0}>
                      <summary>
                        {t("version", { number })}, {shownMoment(locale, submittedAt)}
                      </summary>
                      <div className={commerce.stack}>
                        {isLate && (
                          <p>
                            <StateBadge look="wait">{t("wasLate")}</StateBadge>
                          </p>
                        )}
                        <Text text={textOf(paragraphs)} />
                      </div>
                    </details>
                  </li>
                ))}
              </ol>
            </Section>
          )}
          {data.versions.length > 1 && (
            <Section title={t("compare")}>
              <Compare versions={data.versions} draft={null} />
            </Section>
          )}
        </>
      )}
    </StudentFrame>
  );
}

function Text({ text }: { text: string }) {
  const t = useTranslations("work");
  if (!text) return <p>{t("nothing")}</p>;
  return (
    <>
      <p className={question.words}>{text}</p>
      <WritingCount text={text} />
    </>
  );
}

/** The task closed while something was typed. It can still be copied from here. */
export function NotKept({ writing: { text, plan } }: { writing: { text: string; plan: string } }) {
  const t = useTranslations("work");
  return (
    <div role="alert" className={`${commerce.box} ${commerce.warning}`}>
      <strong>{t("notKept")}</strong>
      <p>{t("notKeptHelp")}</p>
      {plan && <p className={question.words}>{plan}</p>}
      {text && <p className={question.words}>{text}</p>}
    </div>
  );
}
