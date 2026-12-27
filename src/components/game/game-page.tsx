"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { Answer } from "../../contracts/assessment";
import { gameAttemptSchema, gameHintResponseSchema, type GameAttempt } from "../../contracts/daily-game";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { forgetAnswers, type AnswerKeeper, type KeptAnswers } from "../learning/answer-keeper";
import { clockDifference, useSecondsLeft } from "../learning/clock";
import { Both, SaveState } from "../learning/exam-page";
import exam from "../learning/exam.module.css";
import { AnswerField, PartFrame } from "../learning/paper";
import { ProgressBar } from "../learning/progress";
import { QuestionText } from "../learning/question-text";
import question from "../learning/question.module.css";
import { StudentFrame } from "../learning/student-frame";
import { StateMessage } from "../states/state-message";
import { gameKeeper, gamePath, takeGame } from "./game-answers";
import { GameResultPage } from "./game-result";

/** One game: its questions while it is open, and its result after that. */
export function GamePage({ gameId }: { gameId: string }) {
  return <GameLoader key={gameId} gameId={gameId} />;
}

function GameLoader({ gameId }: { gameId: string }) {
  const t = useTranslations("game");
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery(gamePath(gameId), { locale }), gameAttemptSchema);
  const [isFinished, setIsFinished] = useState(false);
  const isOver = isFinished || failure?.code === "CONFLICT";
  const finish = useCallback(() => {
    forgetAnswers(gameId);
    setIsFinished(true);
  }, [gameId]);
  useEffect(() => {
    if (isOver) forgetAnswers(gameId);
  }, [isOver, gameId]);
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [reload]);
  if (isOver) return <GameResultPage gameId={gameId} />;
  const back = { href: destinationPath(locale, "student", "dailyGame"), label: t("back") };
  return (
    <StudentFrame
      title={data?.subjectName ?? t("title")}
      back={back}
      gone={{ title: t("gone"), message: t("goneHelp"), ...back }}
      isLoading={!data && !failure}
      // What is on the page stays while a second look fails.
      failure={data && failure?.code !== "NOT_FOUND" ? null : failure}
      onRetry={() => void reload()}
    >
      {data && <Game game={data} onFinished={finish} />}
    </StudentFrame>
  );
}

const stuckIn = ({ parts }: KeptAnswers) => Object.keys(parts).find((id) => parts[id]!.state === "conflict" || parts[id]!.state === "unreadable");

function Game({ game, onFinished }: { game: GameAttempt; onFinished: () => void }) {
  const t = useTranslations("game");
  const e = useTranslations("exam");
  const locale = useLocale();
  const { questions, closesAt, now } = game;
  const [keeper] = useState(() => {
    const made = gameKeeper(game, locale);
    takeGame(made, game);
    return made;
  });
  useEffect(() => takeGame(keeper, game), [keeper, game]);
  useEffect(() => {
    window.addEventListener("online", keeper.hurry);
    return () => window.removeEventListener("online", keeper.hurry);
  }, [keeper]);
  const kept = useStore(keeper.store);
  const [difference] = useState(() => clockDifference(now, Date.now()));
  const left = useSecondsLeft(closesAt, difference);
  const [index, setIndex] = useState(() => Math.min(keeper.place, questions.length - 1));
  const [step, setStep] = useState<"questions" | "asking" | "finishing">("questions");
  const heading = useRef<HTMLHeadingElement>(null);
  const show = (next: typeof step, to = index) => {
    keeper.openedAt(to);
    flushSync(() => {
      setIndex(to);
      setStep(next);
    });
    heading.current?.focus();
  };
  const current = questions[index]!;
  const isLast = index === questions.length - 1;
  const empty = questions.filter(({ question: { parts } }) => parts.some(({ part }) => !kept.parts[part.id]?.answer)).length;
  const stuck = stuckIn(kept);
  const isMidnight = left === 0 || kept.end === "ended";
  if (kept.end === "gone") return <StateMessage kind="unavailable" title={t("gone")} message={t("goneHelp")} />;
  if (isMidnight || step === "finishing") {
    return <Finishing heading={heading} gameId={game.id} keeper={keeper} kept={kept} isMidnight={isMidnight} onFinished={onFinished} onBack={() => show("questions", Math.max(0, questions.findIndex(({ question: { parts } }) => parts.some(({ part }) => part.id === stuck))))} />;
  }
  if (step === "asking") {
    return (
      <section className={question.question}>
        <h2 ref={heading} tabIndex={-1} className={exam.heading}>
          {t("finishTitle")}
        </h2>
        <p>{empty === 0 ? t("allAnswered") : t("someEmpty", { count: empty })}</p>
        <p>{t(stuck ? "stuck" : "finishOnce")}</p>
        <div className={commerce.row}>
          <Button
            variant="primary"
            isDisabled={stuck !== undefined}
            onPress={() => {
              keeper.hurry();
              show("finishing");
            }}
          >
            {t("finish")}
          </Button>
          <Button variant="outline" onPress={() => show("questions")}>
            {t("toQuestions")}
          </Button>
        </div>
      </section>
    );
  }
  return (
    <div data-quiet="" className={exam.exam}>
      <ProgressBar value={index + 1} max={questions.length} label={t("questionOf", { number: index + 1, total: questions.length })} />
      <OneQuestion key={current.question.id} heading={heading} gameId={game.id} current={current} index={index} total={questions.length} keeper={keeper} kept={kept} />
      <div className={exam.steps}>
        <Button variant="outline" isDisabled={index === 0} onPress={() => show("questions", index - 1)}>
          {e("previous")}
        </Button>
        <Button variant="primary" onPress={() => (isLast ? show("asking") : show("questions", index + 1))}>
          {isLast ? t("finish") : e("next")}
        </Button>
      </div>
      <SaveState kept={kept} isUploading={false} />
      <p className={commerce.note}>{t("closes", { time: shownMoment(locale, closesAt) })}</p>
    </div>
  );
}

type OneQuestionProps = {
  heading: RefObject<HTMLHeadingElement | null>;
  gameId: string;
  current: GameAttempt["questions"][number];
  index: number;
  total: number;
  keeper: AnswerKeeper;
  kept: KeptAnswers;
};

function OneQuestion({ heading, gameId, current, index, total, keeper, kept }: OneQuestionProps) {
  const t = useTranslations("game");
  const e = useTranslations("exam");
  const locale = useLocale();
  const { stem, parts, language } = current.question;
  return (
    <section className={question.question}>
      <h2 ref={heading} tabIndex={-1} className={exam.heading}>
        {t("questionOf", { number: index + 1, total })}
      </h2>
      <p className={commerce.note}>{current.topic}</p>
      {language !== locale && <p className={commerce.note}>{e(`only.${language}`)}</p>}
      <QuestionText blocks={stem} lang={language} />
      {parts.map(({ part }, place) => {
        const work = kept.parts[part.id];
        if (!work) return null;
        const change = (answer: Answer | null) => keeper.change(part.id, { answer }, part.kind !== "choice");
        return (
          <PartFrame key={part.id} index={place} total={parts.length} marks={part.marks}>
            <QuestionText blocks={part.prompt} lang={language} />
            {work.state === "conflict" && work.other ? (
              <Both part={part} lang={language} mine={work.answer} other={work.other.answer} onChoose={(which) => keeper.choose(part.id, which)} />
            ) : (
              <AnswerField part={part} lang={language} answer={work.answer} onChange={change} />
            )}
            {work.state === "unreadable" && (
              <p role="alert" className={`${commerce.box} ${commerce.warning}`}>
                {e(part.kind === "number" ? "notANumber" : "notTaken")}
              </p>
            )}
          </PartFrame>
        );
      })}
      {current.hasHint && <Hint gameId={gameId} questionId={current.question.id} lang={language} given={current.hint} />}
    </section>
  );
}

function Hint({ gameId, questionId, lang, given }: { gameId: string; questionId: string; lang: string; given: string | null }) {
  const t = useTranslations("game");
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [asked, setAsked] = useState<string | null>(null);
  const hint = asked ?? given;
  const ask = async () => {
    const result = await send({ method: "POST", path: withQuery(`${gamePath(gameId)}/questions/${encodeURIComponent(questionId)}/hint`, { locale: lang }), reply: gameHintResponseSchema, isKeyed: true });
    if (result?.ok) setAsked(result.data.hint);
  };
  return (
    <>
      <div role="status">
        {hint && (
          <div className={commerce.box}>
            <strong>{t("hintIs")}</strong>
            <QuestionText blocks={[{ kind: "text", text: hint }]} lang={lang} />
          </div>
        )}
      </div>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {!hint && (
        <div className={commerce.row}>
          <Button variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void ask()}>
            {t("hint")}
          </Button>
          <span className={commerce.note}>{t("hintHelp")}</span>
        </div>
      )}
    </>
  );
}

type FinishingProps = {
  heading: RefObject<HTMLHeadingElement | null>;
  gameId: string;
  keeper: AnswerKeeper;
  kept: KeptAnswers;
  /** The server ends it by itself, with the answers that it has. */
  isMidnight: boolean;
  onFinished: () => void;
  onBack: () => void;
};

/** Every answer is saved first. Only then does the game end. */
function Finishing({ heading, gameId, keeper, kept, isMidnight, onFinished, onBack }: FinishingProps) {
  const t = useTranslations("game");
  const locale = useLocale();
  const e = useTranslations("exam");
  const { send, failure, waitSeconds } = useRequest();
  const isWaiting = Object.values(kept.parts).some(({ state }) => state === "waiting");
  const isStuck = stuckIn(kept) !== undefined;
  const mayGo = !isMidnight && !isWaiting && !isStuck;
  const finish = useCallback(async () => {
    const result = await send({ method: "POST", path: withQuery(`${gamePath(gameId)}/finish`, { locale }), isKeyed: true });
    // It was finished somewhere else, or the day is over.
    if (result?.ok || result?.failure.code === "CONFLICT") onFinished();
  }, [send, gameId, locale, onFinished]);
  const latest = useRef(finish);
  useEffect(() => {
    latest.current = finish;
  });
  useEffect(() => keeper.hurry(), [keeper]);
  useEffect(() => {
    if (mayGo) void latest.current();
  }, [mayGo]);
  useEffect(() => {
    if (!isMidnight) return;
    // The server's day has to be over as well when the result is asked for.
    const timer = setTimeout(onFinished, 1500);
    return () => clearTimeout(timer);
  }, [isMidnight, onFinished]);
  return (
    <section data-quiet="" className={question.question}>
      <h2 ref={heading} tabIndex={-1} className={exam.heading}>
        {t(isMidnight ? "midnight" : "finishing")}
      </h2>
      <p role="status">{isMidnight ? t("midnightHelp") : isStuck ? t("stuck") : isWaiting ? (kept.isCutOff ? e("cutOff") : t("savingFirst")) : ""}</p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {!isMidnight && (failure || isStuck || isWaiting) && (
        <div className={commerce.row}>
          {failure && (
            <Button variant="primary" isDisabled={waitSeconds > 0} onPress={() => void finish()}>
              {e("tryAgain")}
            </Button>
          )}
          <Button variant="outline" onPress={onBack}>
            {t("toQuestions")}
          </Button>
        </div>
      )}
    </section>
  );
}
