"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { attemptsResponseSchema, difficulties, practiceTopicsResponseSchema, testsResponseSchema, type AttemptSummary, type StudentTest, type testKinds } from "../../contracts/assessment";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Section, StateBadge } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { StartTest, useStart } from "./start-test";

/** P20, for students. The mock tests of their courses, and what they did before. */
export function MockTestsPage() {
  const t = useTranslations("myTests");
  const locale = useLocale();
  if (!useWorkspaceViewer()) return null;
  return (
    <PageFrame title={t("title")} intro={t("intro")}>
      <Tests kind="mock" />
      <Section title={t("earlier")}>
        <OwnList path={withQuery("/attempts", { locale })} reply={attemptsResponseSchema} label={t("earlier")} empty={<p>{t("noEarlier")}</p>}>
          {(attempt) => <Earlier key={attempt.id} attempt={attempt} />}
        </OwnList>
      </Section>
    </PageFrame>
  );
}

/** P20b. Practice by topic, and the practice sets of the courses. */
export function PracticePage() {
  const t = useTranslations("myTests");
  if (!useWorkspaceViewer()) return null;
  return (
    <PageFrame title={t("practiceTitle")} intro={t("practiceIntro")}>
      <Section title={t("byTopic")}>
        <ByTopic />
      </Section>
      <Section title={t("sets")}>
        <Tests kind="practice" />
      </Section>
    </PageFrame>
  );
}

function Tests({ kind }: { kind: (typeof testKinds)[number] }) {
  const t = useTranslations("myTests");
  const locale = useLocale();
  const none =
    kind === "practice" ? (
      <p>{t("noSets")}</p>
    ) : (
      <StateMessage kind="empty" title={t("none")} message={t("noneHelp")} actions={<Link href={destinationPath(locale, "student", "practice")}>{t("practiceTitle")}</Link>} />
    );
  return (
    <OwnList path={withQuery("/tests", { locale, kind })} reply={testsResponseSchema} label={t(kind === "mock" ? "title" : "sets")} empty={none}>
      {(test) => <TestCard key={test.id} test={test} />}
    </OwnList>
  );
}

function TestCard({ test }: { test: StudentTest }) {
  const t = useTranslations();
  const locale = useLocale();
  const { id, courseId, courseTitle, title, minutes, questions, marks, attemptsLeft, openAttemptId, lastAttemptId } = test;
  const facts = [
    t("myTests.questions", { count: questions }),
    t("paper.marks", { count: marks }),
    minutes === null ? t("study.noTimeLimit") : t("study.timeLimit", { count: minutes }),
    attemptsLeft !== null && t("myTests.left", { count: attemptsLeft }),
  ].filter(Boolean);
  return (
    <li className={commerce.item}>
      <Link href={linkedPagePath(locale, "studentCourse", { courseId })} className={commerce.note}>
        {courseTitle}
      </Link>
      <strong className={commerce.name}>{title}</strong>
      <p className={commerce.note}>{facts.join(" · ")}</p>
      <div className={commerce.row}>
        {openAttemptId ? (
          <Link className={commerce.action} href={linkedPagePath(locale, "exam", { attemptId: openAttemptId })} aria-label={`${t("home.goOnTest")}: ${title}`}>
            {t("home.goOnTest")}
          </Link>
        ) : (
          attemptsLeft !== 0 && <StartTest testId={id} title={title} minutes={minutes} {...(lastAttemptId && { label: t("startTest.again") })} />
        )}
        {lastAttemptId && (
          <Link href={linkedPagePath(locale, "examResults", { attemptId: lastAttemptId })} aria-label={`${t("study.lastResult")}: ${title}`}>
            {t("study.lastResult")}
          </Link>
        )}
      </div>
    </li>
  );
}

function Earlier({ attempt: { id, title, state, startedAt, marks, outOf, canOpen } }: { attempt: AttemptSummary }) {
  const t = useTranslations();
  const locale = useLocale();
  const page = linkedPagePath(locale, state === "open" ? "exam" : "examResults", { attemptId: id });
  return (
    <li className={commerce.item}>
      <strong className={commerce.name}>{canOpen ? <Link href={page}>{title}</Link> : title}</strong>
      <div className={commerce.row}>
        {state === "open" ? (
          <StateBadge look="wait">{t("myTests.stillOpen")}</StateBadge>
        ) : (
          marks !== null && <span>{t("study.marks", { marks, outOf })}</span>
        )}
        {state === "provisional" && <StateBadge look="wait">{t("results.provisional")}</StateBadge>}
        <span className={commerce.note}>{shownDay(locale, startedAt)}</span>
      </div>
      {!canOpen && <p className={commerce.note}>{t("myTests.closed")}</p>}
    </li>
  );
}

const any = "any";
const mostQuestions = 50;
const mostTopics = 20;

function ByTopic() {
  const t = useTranslations();
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery("/practice-topics", { locale }), practiceTopicsResponseSchema);
  const { values, change } = useFormDraft("practice", { subject: "", topics: [] as string[], difficulty: any, count: "10" });
  const [error, setError] = useState("");
  const request = useStart();
  if (!data) {
    if (!failure) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
    return (
      <>
        <FormProblem failure={failure} waitSeconds={0} />
        <div>
          <Button variant="outline" onPress={() => void reload()}>
            {t("action.tryAgain")}
          </Button>
        </div>
      </>
    );
  }
  const subjects = [...new Map(data.items.map(({ subject, subjectName }) => [subject, subjectName]))].map(([id, label]) => ({ id, label }));
  if (subjects.length === 0) return <p>{t("myTests.noTopics")}</p>;
  const subject = subjects.some(({ id }) => id === values.subject) ? values.subject : subjects[0]!.id;
  const topics = data.items.filter((item) => item.subject === subject);
  // No topic means all of them.
  const named = values.topics.filter((topic) => topics.some((other) => other.topic === topic));
  const start = () => {
    const count = /^\s*\d{1,3}\s*$/.test(values.count) ? Number(values.count) : 0;
    const isRight = count >= 1 && count <= mostQuestions;
    setError(isRight ? "" : t("form.outOfRange", { min: 1, max: mostQuestions }));
    if (!isRight || named.length > mostTopics) return;
    const difficulty = difficulties.find((name) => name === values.difficulty) ?? null;
    void request.start({ from: "practice", subject, topics: named, difficulty, count });
  };
  return (
    <form
      className={commerce.stack}
      onSubmit={(event) => {
        event.preventDefault();
        start();
      }}
    >
      <div className={commerce.fields}>
        <Select label={t("myTests.subject")} placeholder={t("myTests.choose")} options={subjects} value={subject} onChange={(key) => change({ subject: String(key), topics: [] })} />
        <Select
          label={t("myTests.difficulty")}
          placeholder={t("myTests.choose")}
          options={[{ id: any, label: t("myTests.anyDifficulty") }, ...difficulties.map((id) => ({ id, label: t(`myTests.difficulties.${id}`) }))]}
          value={values.difficulty}
          onChange={(key) => change({ difficulty: String(key) })}
        />
        <TextField label={t("myTests.howMany")} inputMode="numeric" autoComplete="off" isInvalid={error !== ""} value={values.count} onChange={(count) => {
            setError("");
            change({ count });
          }}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      <CheckboxGroup
        label={t("myTests.topics")}
        help={t("myTests.topicsHelp")}
        options={topics.map(({ topic, questions }) => ({ id: topic, label: `${topic} (${questions})` }))}
        value={values.topics}
        onChange={(chosen) => change({ topics: chosen })}
      />
      <div role="alert">{named.length > mostTopics && <p>{t("myTests.tooManyTopics", { count: named.length, max: mostTopics })}</p>}</div>
      {request.failure?.code === "NOT_FOUND" ? <p role="alert">{t("myTests.nothingFits")}</p> : <FormProblem failure={request.failure} waitSeconds={request.waitSeconds} />}
      <div>
        <Button type="submit" variant="primary" isBusy={request.isPending} isDisabled={request.waitSeconds > 0}>
          {t("myTests.startPractice")}
        </Button>
      </div>
    </form>
  );
}
