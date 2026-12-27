"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { suggestedCardsResponseSchema, type Conversation, type TutorMessage } from "../../contracts/assistant";
import { linkedPagePath } from "../../contracts/routes";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { MakeCard } from "../learning/make-card";
import { QuestionText } from "../learning/question-text";
import { aiTimeoutSeconds } from "./assistant";
import { Citations } from "./citations";

type MessagesProps = { conversation: Conversation; onChanged: (messages: Conversation["messages"]) => void };

/** The questions and answers, oldest first. What the AI wrote is only ever text. */
export function Messages({ conversation: { title, messages, place }, onChanged }: MessagesProps) {
  const t = useTranslations("aiTutor");
  const locale = useLocale();
  if (messages.length === 0) return <p className={commerce.note}>{t("nothingYet")}</p>;
  return (
    <ol aria-label={t("messagesIn", { title })} aria-live="polite" className={commerce.list}>
      {messages.map((message) => (
        <li key={message.id} data-from={message.from === "ai" ? "staff" : "student"} className={commerce.message}>
          <p className={commerce.note}>
            <strong>{t(`from.${message.from}`)}</strong> {shownMoment(locale, message.at)}
          </p>
          {message.from === "student" ? (
            <p className={commerce.words}>{message.text}</p>
          ) : (
            <Answer message={message} subject={place.kind === "subject" ? place.subject : null} onChanged={(changed) => onChanged(messages.map((one) => (one.id === changed.id ? changed : one)))} />
          )}
        </li>
      ))}
    </ol>
  );
}

type Answered = Extract<TutorMessage, { from: "ai" }>;
type AnswerProps = { message: Answered; subject: string | null; onChanged: (message: Answered) => void };

function Answer({ message, subject, onChanged }: AnswerProps) {
  const t = useTranslations("aiTutor");
  const locale = useLocale();
  const { id, text, outcome, sources, rating } = message;
  const rate = useRequest();
  const cards = useRequest();
  const [suggested, setSuggested] = useState<{ front: string; back: string }[] | null>(null);
  const path = `/ai-messages/${encodeURIComponent(id)}` as const;
  const choose = async (next: "helpful" | "wrong") => {
    const chosen = rating === next ? null : next;
    const result = await rate.send({ method: "PUT", path: `${path}/rating`, body: { rating: chosen } });
    if (result?.ok) onChanged({ ...message, rating: chosen });
  };
  const suggest = async () => {
    const result = await cards.send({ method: "POST", path: `${path}/flashcards`, reply: suggestedCardsResponseSchema, isKeyed: true, timeoutSeconds: aiTimeoutSeconds });
    if (result?.ok) setSuggested(result.data.items);
  };
  return (
    <>
      {outcome !== "answered" && (
        <p>
          <StateBadge look="wait">{t(`outcome.${outcome}`)}</StateBadge>
        </p>
      )}
      {outcome === "safety" && (
        <div className={`${commerce.box} ${commerce.warning}`}>
          <strong>{t("safetyTitle")}</strong>
          <p>{t("safetyDanger")}</p>
          <p>{t("safetyTalk")}</p>
          <p className={commerce.row}>
            <a href="tel:999">{t("call999")}</a>
            <a href="tel:18111">{t("call18111")}</a>
          </p>
        </div>
      )}
      <QuestionText blocks={[{ kind: "text", text }]} />
      <Citations sources={sources} isForStudent />
      {outcome === "noSource" && (
        <p>
          {t("noSourceHelp")} <Link href={linkedPagePath(locale, "tickets")}>{t("askPerson")}</Link>
        </p>
      )}
      {outcome !== "safety" && (
        <>
          <FormProblem failure={rate.failure ?? cards.failure} waitSeconds={Math.max(rate.waitSeconds, cards.waitSeconds)} />
          <div className={commerce.row}>
            {(["helpful", "wrong"] as const).map((one) => (
              <Button key={one} variant="outline" aria-pressed={rating === one} isDisabled={rate.isPending} onPress={() => void choose(one)}>
                {t(`rate.${one}`)}
              </Button>
            ))}
            {outcome === "answered" && suggested === null && (
              <Button variant="outline" isBusy={cards.isPending} isDisabled={cards.waitSeconds > 0} onPress={() => void suggest()}>
                {t("cards")}
              </Button>
            )}
          </div>
          <p role="status" className={commerce.note}>
            {[rating === "wrong" && t("wrongThanks"), cards.isPending ? t("writingCards") : suggested && t("cardsFound", { count: suggested.length })].filter(Boolean).join(" ")}
          </p>
          {suggested && suggested.length > 0 && (
            <ul aria-label={t("cards")} className={commerce.list}>
              {suggested.map(({ front, back }, index) => (
                <li key={index} className={commerce.box}>
                  <strong>
                    <QuestionText blocks={[{ kind: "text", text: front }]} />
                  </strong>
                  <QuestionText blocks={[{ kind: "text", text: back }]} />
                  <MakeCard from={`answer ${id} ${index}`} start={{ front: front.slice(0, 2000), back: back.slice(0, 2000), subject, topic: null, noteId: null }} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
