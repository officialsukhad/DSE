"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { resultSchema, testsResponseSchema, type Result } from "../../contracts/assessment";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { GivenAnswer } from "./given-answer";
import { useAll } from "../publishing/use-all";
import styles from "./learning.module.css";
import { optionLetter, PartFrame } from "./paper";
import { ProgressBar } from "./progress";
import { QuestionText } from "./question-text";
import question from "./question.module.css";
import { StartTest } from "./start-test";
import { StudentFrame } from "./student-frame";
import { shownTime } from "./time";

const attemptPath = (id: string): `/${string}` => `/attempts/${encodeURIComponent(id)}`;

/** P22. What came out of a test, with every explanation. */
export function ResultsPage({ attemptId }: { attemptId: string }) {
  return <ResultsLoader key={attemptId} attemptId={attemptId} />;
}

function ResultsLoader({ attemptId }: { attemptId: string }) {
  const t = useTranslations("results");
  const exam = useTranslations("exam");
  const locale = useLocale();
  const router = useRouter();
  const { data, failure, reload, set } = useOwn(withQuery(`${attemptPath(attemptId)}/result`, { locale }), resultSchema);
  const isOpen = failure?.code === "CONFLICT";
  const examPage = linkedPagePath(locale, "exam", { attemptId });
  useEffect(() => {
    if (isOpen) router.replace(examPage);
  }, [isOpen, examPage, router]);
  return (
    <StudentFrame
      title={data?.title ?? t("title")}
      back={{ href: destinationPath(locale, "student", "mockTests"), label: exam("toTests") }}
      gone={{ title: t("gone"), message: t("goneHelp"), href: destinationPath(locale, "student", "mockTests"), label: exam("toTests") }}
      isLoading={(!data && !failure) || isOpen}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data && <Results result={data} onChanged={set} />}
    </StudentFrame>
  );
}

type Part = Result["questions"][number]["parts"][number];
const looks = { right: "good", marked: "good", selfMarked: "good", wrong: "wait", unanswered: "wait", waiting: undefined, notMarked: "wait" } as const;
const needsWork = ({ outcome }: Part) => outcome === "wrong" || outcome === "unanswered" || outcome === "notMarked";

function Results({ result, onChanged }: { result: Result; onChanged: (result: Result) => void }) {
  const t = useTranslations("results");
  const all = useTranslations();
  const locale = useLocale();
  const { attemptId, testId, title, state, submittedAt, endedByTime, extraPercent, marks, outOf, selfMarks, selfOutOf, correction, topics, questions, canRetry } = result;
  const [isOnlyWork, setIsOnlyWork] = useState(false);
  const shown = questions.map((one, index) => ({ one, index })).filter(({ one }) => !isOnlyWork || one.parts.some(needsWork));
  const hasMistakes = questions.some(({ parts }) => parts.some(({ outcome, part }) => part.kind !== "written" && (outcome === "wrong" || outcome === "unanswered")));
  return (
    <>
      <div className={commerce.stack}>
        {outOf > 0 && <p className={question.total}>{all("study.marks", { marks, outOf })}</p>}
        {questions.some(({ parts }) => parts.some(({ outcome }) => outcome === "selfMarked")) && <p>{t("selfMarks", { marks: selfMarks, outOf: selfOutOf })}</p>}
        {state === "provisional" && <p className={`${commerce.box} ${commerce.warning}`}>{t("waits")}</p>}
        {correction && (
          <p className={`${commerce.box} ${commerce.warning}`}>{t("corrected", { time: shownMoment(locale, correction.at), before: correction.marksBefore })}</p>
        )}
        <p className={commerce.note}>
          {[t("submitted", { time: shownMoment(locale, submittedAt) }), endedByTime && t("endedByTime"), extraPercent > 0 && t("extraTime", { percent: extraPercent })].filter(Boolean).join(" ")}
        </p>
        <div className={commerce.row}>
          {hasMistakes && <Link href={destinationPath(locale, "student", "mistakeBook")}>{t("toMistakes")}</Link>}
          {canRetry && testId && <Retry testId={testId} title={title} />}
        </div>
      </div>
      {topics.length > 1 && (
        <Section title={t("byTopic")}>
          <ul className={styles.lines}>
            {topics.map((topic) => {
              const words = all("study.marks", { marks: topic.marks, outOf: topic.outOf });
              return (
                <li key={topic.topic}>
                  <span>{topic.topic}</span>
                  <span className={commerce.note}>{words}</span>
                  <ProgressBar value={topic.marks} max={topic.outOf} label={`${topic.topic}: ${words}`} />
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      <Section title={t("answers")}>
        <div>
          <Button variant="outline" aria-pressed={isOnlyWork} onPress={() => setIsOnlyWork(!isOnlyWork)}>
            {t(isOnlyWork ? "showAll" : "showWork")}
          </Button>
        </div>
        {shown.length === 0 && <p>{t("allRight")}</p>}
        <ol className={commerce.list}>
          {shown.map(({ one, index }) => (
            <li key={one.id} className={commerce.box}>
              <h3>{all("exam.question", { number: index + 1 })}</h3>
              <p className={commerce.note}>{one.topic}</p>
              <QuestionText blocks={one.stem} lang={one.language} />
              {one.parts.map((part, place) => (
                <ResultPart key={part.id} attemptId={attemptId} index={place} total={one.parts.length} part={part} lang={one.language} onChanged={onChanged} />
              ))}
              {one.lesson && (
                <p>
                  <Link href={linkedPagePath(locale, "lesson", { courseId: one.lesson.courseId, lessonId: one.lesson.lessonId })}>{t("toLesson", { title: one.lesson.title })}</Link>
                </p>
              )}
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}

/** The result does not say how long the test takes, so the list of tests is asked. */
function Retry({ testId, title }: { testId: string; title: string }) {
  const t = useTranslations("startTest");
  const locale = useLocale();
  const { items } = useAll(withQuery("/tests", { locale }), testsResponseSchema);
  const test = items?.find(({ id }) => id === testId);
  return test ? <StartTest testId={testId} title={title} minutes={test.minutes} label={t("again")} /> : null;
}

type ResultPartProps = { attemptId: string; index: number; total: number; part: Part; lang: string; onChanged: (result: Result) => void };

function ResultPart({ attemptId, index, total, part: found, lang, onChanged }: ResultPartProps) {
  const t = useTranslations("results");
  return (
    <PartFrame
      index={index}
      total={total}
      marks={found.part.marks}
      beside={<StateBadge look={looks[found.outcome]}>{t(`outcome.${found.outcome}`, { marks: found.marks ?? 0 })}</StateBadge>}
    >
      <PartWithAnswer found={found} lang={lang} />
      {found.seconds > 0 && <p className={commerce.note}>{t("time", { time: shownTime(found.seconds) })}</p>}
      {found.part.kind === "written" && (found.outcome === "notMarked" || found.outcome === "selfMarked") && (
        <SelfMark attemptId={attemptId} found={found} onChanged={onChanged} />
      )}
    </PartFrame>
  );
}

/** What was asked and answered, and what is right. Also in the Mistake Book. */
export function PartWithAnswer({ found: { part, answer, right, explanation, guide, comment }, lang }: { found: Part; lang: string }) {
  const t = useTranslations("paper");
  return (
    <>
      <QuestionText blocks={part.prompt} lang={lang} />
      {part.kind === "choice" ? (
        <ul className={question.options}>
          {part.options.map(({ id, content }, place) => {
            const isChosen = answer?.kind === "choice" && answer.optionIds.includes(id);
            const isRight = right?.optionIds.includes(id);
            return (
              <li key={id} className={question.option} data-chosen={isChosen || undefined}>
                <span className={question.letter}>{optionLetter(place)}</span>
                <span />
                <span>
                  <QuestionText blocks={content} lang={lang} />
                  {isRight && <span className={question.right}>{t("rightAnswer")}</span>}
                  {isChosen && <span className={question.chosen}>{t("answer")}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={question.answer}>
          <strong>{t("answer")}</strong>
          <GivenAnswer part={part} lang={lang} answer={answer} />
        </div>
      )}
      {part.kind === "choice" && !answer && <p className={commerce.note}>{t("noAnswer")}</p>}
      {right?.value != null && (
        <div className={question.answer}>
          <strong>{t("rightAnswer")}</strong>
          <p>{[right.value, part.kind === "number" && part.unit].filter(Boolean).join(" ")}</p>
        </div>
      )}
      {guide && guide.length > 0 && (
        <div className={question.answer}>
          <strong>{t("guide")}</strong>
          <QuestionText blocks={guide} lang={lang} />
        </div>
      )}
      {explanation.length > 0 && (
        <div className={question.answer}>
          <strong>{t("explanation")}</strong>
          <QuestionText blocks={explanation} lang={lang} />
        </div>
      )}
      {comment && (
        <div className={question.answer}>
          <strong>{t("comment")}</strong>
          <p className={question.words}>{comment}</p>
        </div>
      )}
    </>
  );
}

/** The student gives the marks, after comparing with the marking scheme. */
function SelfMark({ attemptId, found, onChanged }: { attemptId: string; found: Part; onChanged: (result: Result) => void }) {
  const t = useTranslations("results");
  const all = useTranslations();
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [said, setSaid] = useState("");
  const choices = Array.from({ length: found.part.marks * 2 + 1 }, (_, index) => String(index / 2));
  const save = async (marks: number) => {
    setSaid("");
    const result = await send({
      method: "PUT",
      path: withQuery(`${attemptPath(attemptId)}/self-marks/${encodeURIComponent(found.id)}`, { locale }),
      body: { marks },
      reply: resultSchema,
    });
    if (!result?.ok) return;
    onChanged(result.data);
    setSaid(t("selfMarkSaved"));
  };
  return (
    <div className={commerce.stack}>
      <Select
        label={t("giveMarks")}
        help={t("giveMarksHelp")}
        placeholder={all("myTests.choose")}
        options={choices.map((id) => ({ id, label: all("study.marks", { marks: Number(id), outOf: found.part.marks }) }))}
        isDisabled={isPending || waitSeconds > 0}
        value={found.marks === null || found.outcome === "notMarked" ? null : String(found.marks)}
        onChange={(key) => key !== null && void save(Number(key))}
      />
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Said>{said}</Said>
    </div>
  );
}
