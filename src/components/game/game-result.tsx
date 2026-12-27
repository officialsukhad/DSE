"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { gameResultSchema, type GameResult } from "../../contracts/daily-game";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownList, shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { useStore } from "../identity/store";
import { lostAnswers } from "../learning/answer-keeper";
import { PartFrame } from "../learning/paper";
import { PartWithAnswer } from "../learning/part-with-answer";
import { QuestionText } from "../learning/question-text";
import question from "../learning/question.module.css";
import { StudentFrame } from "../learning/student-frame";
import { momentOf } from "../learning/time";
import { StateMessage } from "../states/state-message";
import { gamePath } from "./game-answers";

/** What came out of a game, with every explanation. */
export function GameResultPage({ gameId }: { gameId: string }) {
  const t = useTranslations("game");
  const action = useTranslations("action");
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery(`${gamePath(gameId)}/result`, { locale }), gameResultSchema);
  const back = { href: destinationPath(locale, "student", "dailyGame"), label: t("back") };
  // Just after midnight the server may still say that it is open.
  const isEarly = failure?.code === "CONFLICT";
  return (
    <StudentFrame title={t("result")} back={back} gone={{ title: t("gone"), message: t("goneHelp"), ...back }} isLoading={!data && !failure} failure={isEarly ? null : failure} onRetry={() => void reload()}>
      {isEarly && (
        <StateMessage
          kind="error"
          title={t("notReady")}
          actions={
            <Button variant="outline" onPress={() => location.reload()}>
              {action("tryAgain")}
            </Button>
          }
        />
      )}
      {data && <OneResult result={data} />}
    </StudentFrame>
  );
}

const looks = { right: "good", marked: "good", selfMarked: "good", wrong: "wait", unanswered: "wait", waiting: undefined, notMarked: "wait" } as const;

function OneResult({ result: { attemptId, subjectName, day, finishedAt, endedByMidnight, marks, outOf, questions, hintsUsed, streakDays } }: { result: GameResult }) {
  const t = useTranslations("game");
  const r = useTranslations("results");
  const all = useTranslations();
  const locale = useLocale();
  const lost = useStore(lostAnswers)[attemptId] ?? 0;
  return (
    <>
      <div className={commerce.stack}>
        <p>
          {shownList(locale, [subjectName, shownDay(locale, momentOf(day))])}
        </p>
        <p className={question.total}>{all("study.marks", { marks, outOf })}</p>
        {lost > 0 && <p className={`${commerce.box} ${commerce.warning}`}>{r("lost", { count: lost })}</p>}
        <p className={commerce.note}>
          {[endedByMidnight ? t("endedByMidnight") : t("finished", { time: shownMoment(locale, finishedAt) }), t("hints", { count: hintsUsed }), t("streak", { count: streakDays })].join(" ")}
        </p>
      </div>
      <Section title={r("answers")}>
        <ol className={commerce.list}>
          {questions.map((one, index) => (
            <li key={one.id} className={commerce.box}>
              <h3>{all("exam.question", { number: index + 1 })}</h3>
              <p className={commerce.note}>{one.topic}</p>
              <QuestionText blocks={one.stem} lang={one.language} />
              {one.parts.map((found, place) => (
                <PartFrame key={found.id} index={place} total={one.parts.length} marks={found.part.marks} beside={<StateBadge look={looks[found.outcome]}>{r(`outcome.${found.outcome}`, { marks: found.marks ?? 0 })}</StateBadge>}>
                  <PartWithAnswer found={found} lang={one.language} />
                </PartFrame>
              ))}
              {one.lesson && (
                <p>
                  <Link href={linkedPagePath(locale, "lesson", { courseId: one.lesson.courseId, lessonId: one.lesson.lessonId })}>{r("toLesson", { title: one.lesson.title })}</Link>
                </p>
              )}
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}
