"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { attemptSchema, resultSchema, type Answer, type Attempt, type PaperQuestion } from "../../contracts/assessment";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { callApi } from "../identity/api-client";
import { FormProblem } from "../identity/form-problem";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { StateMessage } from "../states/state-message";
import { forgetAnswers, keeperOf, type AnswerKeeper, type KeptAnswers, type PartWork } from "./answer-keeper";
import { AddFiles } from "./attached-files";
import { clockDifference, spokenMinutes, useSecondsLeft } from "./clock";
import styles from "./exam.module.css";
import { AnswerField, partLetter, PartFrame, type PaperPart } from "./paper";
import { GivenAnswer } from "./given-answer";
import { QuestionText } from "./question-text";
import question from "./question.module.css";
import { StudentFrame } from "./student-frame";
import { shownTime } from "./time";

const attemptPath = (id: string): `/${string}` => `/attempts/${encodeURIComponent(id)}`;

/** P21. A test while it is open: one question at a time, with every answer saved as it changes. */
export function ExamPage({ attemptId }: { attemptId: string }) {
  return <ExamLoader key={attemptId} attemptId={attemptId} />;
}

function ExamLoader({ attemptId }: { attemptId: string }) {
  const t = useTranslations("exam");
  const locale = useLocale();
  const router = useRouter();
  const { data, failure, reload } = useOwn(withQuery(attemptPath(attemptId), { locale }), attemptSchema);
  const isOver = failure?.code === "CONFLICT" || data?.state === "submitted";
  const results = linkedPagePath(locale, "examResults", { attemptId });
  useEffect(() => {
    if (!isOver) return;
    forgetAnswers(attemptId);
    router.replace(results);
  }, [isOver, attemptId, results, router]);
  // Another device may have changed the clock's end or the answers while this tab slept.
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [reload]);
  const gone = { title: t("gone"), message: t("goneHelp"), href: destinationPath(locale, "student", "mockTests"), label: t("toTests") };
  return (
    <StudentFrame
      title={data?.title ?? t("title")}
      gone={gone}
      isWide
      isLoading={(!data && !failure) || isOver}
      // What is on the page stays while a second look fails.
      failure={data && failure?.code !== "NOT_FOUND" ? null : failure}
      onRetry={() => void reload()}
    >
      {data && !isOver && <Exam attempt={data} results={results} />}
    </StudentFrame>
  );
}

const waitsFor = (parts: KeptAnswers["parts"], state: PartWork["state"]) => Object.keys(parts).filter((id) => parts[id]!.state === state);
const isEmpty = (work: PartWork | undefined) => !work?.answer;

function Exam({ attempt, results }: { attempt: Attempt; results: string }) {
  const t = useTranslations("exam");
  const locale = useLocale();
  const { id, questions, endsAt } = attempt;
  const [keeper] = useState(() => {
    const made = keeperOf(id, async ({ attemptId, partId }) => {
      const found = await callApi({ method: "GET", path: withQuery(attemptPath(attemptId), { locale }), reply: attemptSchema });
      if (!found.ok) return found.failure.code === "CONFLICT" || found.failure.code === "NOT_FOUND" ? null : found.failure;
      return found.data.questions.flatMap(({ parts }) => parts).find(({ part }) => part.id === partId) ?? null;
    });
    made.take(attempt);
    return made;
  });
  useEffect(() => keeper.take(attempt), [keeper, attempt]);
  const [difference, setDifference] = useState(() => clockDifference(attempt.now, Date.now()));
  const [seen, setSeen] = useState(attempt.now);
  if (seen !== attempt.now) {
    setSeen(attempt.now);
    // The first reading after the reply is close enough, and a later one corrects it.
    // eslint-disable-next-line react-hooks/purity
    setDifference(clockDifference(attempt.now, Date.now()));
  }
  const kept = useStore(keeper.store);
  const left = useSecondsLeft(endsAt, difference);
  const [startedWith] = useState(left ?? 0);
  const isTimeUp = left === 0;
  const [index, setIndex] = useState(() => Math.min(keeper.place, questions.length - 1));
  const [isReviewing, setIsReviewing] = useState(false);
  const [isHandingIn, setIsHandingIn] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = questions[Math.min(index, questions.length - 1)]!;

  useEffect(() => {
    window.addEventListener("online", keeper.hurry);
    return () => window.removeEventListener("online", keeper.hurry);
  }, [keeper]);
  const waiting = waitsFor(kept.parts, "waiting").length;
  useEffect(() => {
    if (waiting === 0) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [waiting]);
  useTimeOn(keeper, current, isReviewing || isTimeUp);

  const open = (to: number) => {
    keeper.openedAt(to);
    flushSync(() => {
      setIndex(to);
      setIsReviewing(false);
    });
    heading.current?.focus();
  };
  const review = () => {
    keeper.hurry();
    flushSync(() => setIsReviewing(true));
    heading.current?.focus();
  };
  const spoken = spokenMinutes(left, startedWith);

  if (kept.end === "gone") return <StateMessage kind="unavailable" title={t("gone")} message={t("goneHelp")} />;
  if (isTimeUp || kept.end === "ended" || isHandingIn) {
    return (
      <HandIn
        id={id}
        keeper={keeper}
        kept={kept}
        isOver={isTimeUp || kept.end === "ended"}
        results={results}
        onBack={(partId) => {
          setIsHandingIn(false);
          const place = questions.findIndex(({ parts }) => parts.some(({ part }) => part.id === partId));
          if (place >= 0) open(place);
        }}
      />
    );
  }
  return (
    <div data-quiet="" className={styles.exam}>
      <div className={styles.bar}>
        {left !== null && (
          <p role="timer" aria-live="off" className={styles.clock} data-near={left <= 300 || undefined}>
            <span>{t("timeLeft")}</span> <strong>{shownTime(left)}</strong>
          </p>
        )}
        <SaveState kept={kept} />
        {!isReviewing && index < questions.length - 1 && (
          <Button variant="outline" onPress={review}>
            {t("review")}
          </Button>
        )}
      </div>
      <p role="status" className={styles.spoken}>
        {spoken !== null && t("minutesLeft", { count: spoken })}
      </p>
      <div className={styles.columns}>
        <div className={styles.main}>
          {attempt.instructions && !isReviewing && (
            <details className={commerce.fold} open={index === 0}>
              <summary>{t("instructions")}</summary>
              <p className={styles.instructions}>{attempt.instructions}</p>
            </details>
          )}
          {isReviewing ? (
            <Review
              heading={heading}
              attempt={attempt}
              kept={kept}
              onOpen={open}
              onBack={() => open(index)}
              onHandIn={() => {
                keeper.hurry();
                setIsHandingIn(true);
              }}
            />
          ) : (
            <>
              <OneQuestion key={current.id} heading={heading} attemptId={id} index={index} total={questions.length} current={current} keeper={keeper} kept={kept} />
              <div className={styles.steps}>
                <Button variant="outline" isDisabled={index === 0} onPress={() => open(index - 1)}>
                  {t("previous")}
                </Button>
                {index < questions.length - 1 ? (
                  <Button variant="primary" onPress={() => open(index + 1)}>
                    {t("next")}
                  </Button>
                ) : (
                  <Button variant="primary" onPress={review}>
                    {t("toReview")}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
        <Palette questions={questions} kept={kept} current={isReviewing ? null : index} onOpen={open} />
      </div>
      {endsAt && <p className={commerce.note}>{t("endsAt", { time: shownMoment(locale, endsAt) })}</p>}
    </div>
  );
}

/** Counts the time on the question that is open, for the student's own information. */
function useTimeOn(keeper: AnswerKeeper, { parts }: PaperQuestion, isAway: boolean) {
  const partId = parts[0]!.part.id;
  useEffect(() => {
    if (isAway) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") keeper.spent(partId, 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [keeper, partId, isAway]);
}

function SaveState({ kept }: { kept: KeptAnswers }) {
  const t = useTranslations("exam");
  const waiting = waitsFor(kept.parts, "waiting").length;
  const stuck = waitsFor(kept.parts, "conflict").length + waitsFor(kept.parts, "unreadable").length;
  return (
    <p role="status" className={styles.saved} data-look={kept.isCutOff || stuck > 0 ? "wait" : undefined}>
      {waiting > 0 && kept.isCutOff ? t("cutOff") : waiting > 0 ? t("saving") : stuck > 0 ? t("needsYou", { count: stuck }) : t("saved")}
    </p>
  );
}

const placeName = (t: ReturnType<typeof useTranslations<"exam">>, index: number, parts: Attempt["questions"][number]["parts"], kept: KeptAnswers) => {
  const works = parts.map(({ part }) => kept.parts[part.id]);
  const answered = works.filter((work) => !isEmpty(work)).length;
  const names = [t("question", { number: index + 1 }), t(answered === 0 ? "empty" : answered < parts.length ? "partly" : "answered")];
  if (works.some((work) => work?.isFlagged)) names.push(t("flagged"));
  return names.join(", ");
};

type PaletteProps = { questions: Attempt["questions"]; kept: KeptAnswers; current: number | null; onOpen: (index: number) => void };

/** Every question with its state, in words for a screen reader and in shapes for the eye. */
function Palette({ questions, kept, current, onOpen }: PaletteProps) {
  const t = useTranslations("exam");
  return (
    <nav aria-label={t("questions")} className={styles.palette}>
      <h2>{t("questions")}</h2>
      <ol>
        {questions.map(({ id, parts }, index) => {
          const works = parts.map(({ part }) => kept.parts[part.id]);
          const answered = works.filter((work) => !isEmpty(work)).length;
          return (
            <li key={id}>
              <button
                type="button"
                aria-label={placeName(t, index, parts, kept)}
                aria-current={index === current ? "step" : undefined}
                data-answered={answered === 0 ? "no" : answered < parts.length ? "partly" : "yes"}
                data-flagged={works.some((work) => work?.isFlagged) || undefined}
                onClick={() => onOpen(index)}
              >
                {index + 1}
              </button>
            </li>
          );
        })}
      </ol>
      <p aria-hidden="true" className={styles.key}>
        <span data-answered="yes">{t("answered")}</span>
        <span data-answered="no">{t("empty")}</span>
        <span data-flagged="">{t("flagged")}</span>
      </p>
    </nav>
  );
}

type OneQuestionProps = {
  heading: React.RefObject<HTMLHeadingElement | null>;
  attemptId: string;
  index: number;
  total: number;
  current: PaperQuestion;
  keeper: AnswerKeeper;
  kept: KeptAnswers;
};

function OneQuestion({ heading, attemptId, index, total, current: { stem, parts, language }, keeper, kept }: OneQuestionProps) {
  const t = useTranslations("exam");
  const all = useTranslations();
  const locale = useLocale();
  return (
    <section className={question.question}>
      <h2 ref={heading} tabIndex={-1} className={styles.heading}>
        {t("questionOf", { number: index + 1, total })}
      </h2>
      {language !== locale && <p className={commerce.note}>{t(`only.${language}`)}</p>}
      <QuestionText blocks={stem} lang={language} />
      {parts.map(({ part }, place) => {
        const work = kept.parts[part.id];
        if (!work) return null;
        const change = (answer: Answer | null, isTyping = false) => keeper.change(part.id, { answer }, isTyping);
        const files = work.answer?.kind === "written" ? work.answer.fileIds : [];
        const letter = parts.length > 1 ? all("paper.part", { letter: partLetter(place) }) : t("question", { number: index + 1 });
        return (
          <PartFrame
            key={part.id}
            index={place}
            total={parts.length}
            marks={part.marks}
            beside={
              <Button aria-pressed={work.isFlagged} aria-label={`${t("flag")}: ${letter}`} onPress={() => keeper.change(part.id, { isFlagged: !work.isFlagged })}>
                {t(work.isFlagged ? "unflag" : "flag")}
              </Button>
            }
          >
            <QuestionText blocks={part.prompt} lang={language} />
            {work.state === "conflict" && work.other ? (
              <Both part={part} lang={language} mine={work.answer} other={work.other.answer} onChoose={(which) => keeper.choose(part.id, which)} />
            ) : (
              <AnswerField part={part} lang={language} answer={work.answer} onChange={(answer) => change(answer, part.kind !== "choice")}>
                {part.kind === "written" && part.canAttach && (
                  <AddFiles
                    uploadId={`answer ${attemptId} ${part.id}`}
                    ids={files}
                    onChange={(fileIds) => {
                      const text = work.answer?.kind === "written" ? work.answer.text : "";
                      change(text || fileIds.length > 0 ? { kind: "written", text, fileIds } : null);
                    }}
                  />
                )}
              </AnswerField>
            )}
            {work.state === "unreadable" && (
              <p role="alert" className={`${commerce.box} ${commerce.warning}`}>
                {t(part.kind === "number" ? "notANumber" : "notTaken")}
              </p>
            )}
          </PartFrame>
        );
      })}
    </section>
  );
}

type BothProps = { part: PaperPart; lang: string; mine: Answer | null; other: Answer | null; onChoose: (which: "mine" | "other") => void };

/** Two tabs or devices answered differently. The student chooses. */
function Both({ part, lang, mine, other, onChoose }: BothProps) {
  const t = useTranslations("exam");
  return (
    <div role="alert" className={`${commerce.box} ${commerce.warning}`}>
      <strong>{t("twoAnswers")}</strong>
      <div className={styles.two}>
        {(["mine", "other"] as const).map((which) => (
          <div key={which} className={question.answer}>
            <strong>{t(which)}</strong>
            <GivenAnswer part={part} lang={lang} answer={which === "mine" ? mine : other} />
            <div>
              <Button variant="outline" onPress={() => onChoose(which)}>
                {t(which === "mine" ? "keepMine" : "takeOther")}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

type ReviewProps = {
  heading: React.RefObject<HTMLHeadingElement | null>;
  attempt: Attempt;
  kept: KeptAnswers;
  onOpen: (index: number) => void;
  onBack: () => void;
  onHandIn: () => void;
};

/** What is empty or flagged, before the test is handed in. */
function Review({ heading, attempt: { questions }, kept, onOpen, onBack, onHandIn }: ReviewProps) {
  const t = useTranslations("exam");
  const places = questions.map(({ id, parts }, index) => ({ id, index, works: parts.map(({ part }) => kept.parts[part.id]) }));
  const lists = {
    emptyOnes: places.filter(({ works }) => works.some(isEmpty)),
    flaggedOnes: places.filter(({ works }) => works.some((work) => work?.isFlagged)),
    stuckOnes: places.filter(({ works }) => works.some((work) => work?.state === "conflict" || work?.state === "unreadable")),
  };
  return (
    <section className={question.question}>
      <h2 ref={heading} tabIndex={-1} className={styles.heading}>
        {t("reviewTitle")}
      </h2>
      <p>{lists.emptyOnes.length === 0 ? t("allAnswered") : t("someEmpty", { count: lists.emptyOnes.length, total: questions.length })}</p>
      {(["stuckOnes", "emptyOnes", "flaggedOnes"] as const).map(
        (key) =>
          lists[key].length > 0 && (
            <div key={key} className={commerce.box}>
              <h3 id={`review-${key}`}>{t(key)}</h3>
              <ul aria-labelledby={`review-${key}`} className={styles.jumps}>
                {lists[key].map(({ id, index }) => (
                  <li key={id}>
                    <Button variant="outline" onPress={() => onOpen(index)}>
                      {t("question", { number: index + 1 })}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ),
      )}
      <p>{t("handInOnce")}</p>
      <div className={commerce.row}>
        <Button variant="primary" isDisabled={lists.stuckOnes.length > 0} onPress={onHandIn}>
          {t("handIn")}
        </Button>
        <Button variant="outline" onPress={onBack}>
          {t("goBack")}
        </Button>
      </div>
    </section>
  );
}

type HandInProps = {
  id: string;
  keeper: AnswerKeeper;
  kept: KeptAnswers;
  /** The time is over, so there is no way back. */
  isOver: boolean;
  results: string;
  onBack: (partId: string | null) => void;
};

const tryAgainSeconds = 5;

/** Waits until every answer is saved, and only then sends the request that ends the test. */
function HandIn({ id, keeper, kept, isOver, results, onBack }: HandInProps) {
  const t = useTranslations("exam");
  const locale = useLocale();
  const router = useRouter();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const waiting = waitsFor(kept.parts, "waiting").length;
  const [stuck = null] = [...waitsFor(kept.parts, "conflict"), ...waitsFor(kept.parts, "unreadable")];
  // After the end, the server takes no more answers, so what is not there is not waited for.
  const mayGo = kept.end !== null || (waiting === 0 && (isOver || !stuck));
  const isSent = useRef(false);
  const submit = useCallback(async () => {
    const result = await send({ method: "POST", path: withQuery(`${attemptPath(id)}/submit`, { locale }), reply: resultSchema, isKeyed: true });
    if (!result?.ok) return;
    isSent.current = true;
    forgetAnswers(id);
    router.replace(results);
  }, [send, id, locale, router, results]);
  const latest = useRef(submit);
  useEffect(() => {
    latest.current = submit;
  });
  const hasFailed = failure !== null;
  useEffect(() => keeper.hurry(), [keeper]);
  useEffect(() => {
    if (!mayGo || isSent.current) return;
    if (!hasFailed) void latest.current();
    // At the end of the time nobody has to press a button again.
    else if (isOver && failure.code !== "NOT_FOUND") {
      const timer = setTimeout(() => void latest.current(), Math.max(waitSeconds, tryAgainSeconds) * 1000);
      return () => clearTimeout(timer);
    }
    return undefined;
    // Each failure plans one more try.
  }, [mayGo, isOver, hasFailed, failure, waitSeconds]);
  const line = useRef<HTMLHeadingElement>(null);
  useEffect(() => line.current?.focus(), []);
  return (
    <section data-quiet="" className={question.question}>
      <h2 ref={line} tabIndex={-1} className={styles.heading}>
        {t(isOver ? "timeUp" : "handingIn")}
      </h2>
      <p role="status">{t(!mayGo && kept.isCutOff ? "waitingForNet" : !mayGo && waiting > 0 ? "savingFirst" : isPending ? "sending" : isOver ? "timeUpHelp" : "sending", { count: waiting })}</p>
      {!isOver && stuck && <p>{t("stuckFirst")}</p>}
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {!isOver && !isPending && (
        <div className={commerce.row}>
          {failure && (
            <Button variant="primary" isDisabled={waitSeconds > 0} onPress={() => void submit()}>
              {t("tryAgain")}
            </Button>
          )}
          <Button variant="outline" onPress={() => onBack(stuck)}>
            {t("goBack")}
          </Button>
        </div>
      )}
      {isOver && kept.end === "ended" && waiting > 0 && (
        <div className={`${commerce.box} ${commerce.warning}`}>
          <StateBadge look="wait">{t("tooLate", { count: waiting })}</StateBadge>
        </div>
      )}
    </section>
  );
}
