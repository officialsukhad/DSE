"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { cardBoxDays, cardRatings, flashcardSchema, flashcardsResponseSchema, type CardRating, type Flashcard } from "../../contracts/assessment";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Confirm, ListOfPages, PageFrame, Said, Section } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { useAll } from "../publishing/use-all";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { CardForm, cardLists, emptyCard } from "./card-form";
import styles from "./cards.module.css";
import { findNewest } from "./kept-form";
import { Words } from "./question-text";
import { hongKongToday, momentOf } from "./time";
import { useChanges } from "./use-notes";
import { useStudentSubjects } from "./use-student-subjects";

const cardPath = (id: string): `/${string}` => `/flashcards/${encodeURIComponent(id)}`;

/** P24. Cards to repeat on the day they come back. */
export function FlashcardsPage() {
  return useWorkspaceViewer() ? <Flashcards /> : null;
}

function Flashcards() {
  const t = useTranslations("cards");
  const due = useAll("/flashcards?due=true", flashcardsResponseSchema);
  const changes = useChanges<Flashcard>();
  const [session, setSession] = useState<Flashcard[] | null>(null);
  const [isWriting, setIsWriting] = useState(false);
  const [said, setSaid] = useState("");
  // What was changed on this page since the list was read counts here too.
  const today = hongKongToday();
  const dueNow = due.items && changes.in(due.items).filter(({ dueOn }) => dueOn <= today);

  const start = () => {
    setSaid("");
    setSession(dueNow);
  };
  if (session) {
    return (
      <PageFrame title={t("title")}>
        <Repeat
          cards={session}
          onRead={changes.put}
          onGone={changes.remove}
          onDone={(isAll, count) => {
            setSession(null);
            setSaid(t(isAll ? "allRepeated" : "stopped", { count }));
          }}
        />
      </PageFrame>
    );
  }
  return (
    <PageFrame title={t("title")} intro={t("intro")}>
      <Said>{said}</Said>
      {due.hasFailed ? (
        <div role="alert" className={commerce.box}>
          <p>{t("dueFailed")}</p>
          <div>
            <Button variant="outline" onPress={due.reload}>
              {t("tryAgain")}
            </Button>
          </div>
        </div>
      ) : (
        <div className={commerce.box}>
          <p>{dueNow ? t("due", { count: dueNow.length }) : t("loading")}</p>
          {dueNow && dueNow.length > 0 && (
            <div>
              <Button variant="primary" onPress={start}>
                {t("start")}
              </Button>
            </div>
          )}
        </div>
      )}
      {isWriting ? (
        <CardForm item="card new" card={null} start={emptyCard} onSaved={changes.put} onClose={() => setIsWriting(false)} />
      ) : (
        <div>
          <Button variant="outline" onPress={() => setIsWriting(true)}>
            {t("write")}
          </Button>
        </div>
      )}
      <AllCards changes={changes} />
    </PageFrame>
  );
}

type RepeatProps = { cards: Flashcard[]; onRead: (card: Flashcard) => void; onGone: (id: string) => void; onDone: (isAll: boolean, repeated: number) => void };

/** The box that a rating leads to, as the contract says. Only to show when the card comes back. */
const boxAfter = (box: number, rating: CardRating) =>
  Math.min({ again: 0, hard: Math.max(box, 1), good: box + 1, easy: box + 2 }[rating], cardBoxDays.length - 1);

function Repeat({ cards, onRead, onGone, onDone }: RepeatProps) {
  const t = useTranslations("cards");
  const { send, isPending, failure, setFailure, waitSeconds } = useRequest();
  const [queue, setQueue] = useState(cards);
  const [isOpen, setIsOpen] = useState(false);
  const [note, setNote] = useState("");
  const question = useRef<HTMLDivElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const repeated = useRef(0);
  const card = queue[0]!;

  const goOn = (rest: Flashcard[], words = "") => {
    if (rest.length === 0) return onDone(true, repeated.current);
    flushSync(() => {
      setQueue(rest);
      setIsOpen(false);
      setNote(words);
    });
    question.current?.focus();
  };
  const rate = async (rating: CardRating) => {
    const result = await send({ method: "POST", path: `${cardPath(card.id)}/ratings`, body: { version: card.version, rating }, reply: flashcardSchema, isKeyed: true });
    if (!result) return;
    const rest = queue.slice(1);
    if (result.ok) {
      repeated.current += 1;
      onRead(result.data);
      // A card for "again" comes back at the end of this round.
      return goOn(result.data.dueOn <= hongKongToday() ? [...rest, result.data] : rest);
    }
    if (result.failure.code !== "CONFLICT" && result.failure.code !== "NOT_FOUND") return;
    const newest = result.failure.code === "CONFLICT" ? await findNewest(cardLists, card.id) : "gone";
    if (newest === null) return;
    setFailure(null);
    if (newest === "gone") onGone(card.id);
    else onRead(newest);
    goOn(newest !== "gone" && newest.dueOn <= hongKongToday() ? [newest, ...rest] : rest, t("changedElsewhere"));
  };
  return (
    <div className={commerce.stack}>
      <p className={commerce.note}>{t("left", { count: queue.length })}</p>
      <p role="status">{note}</p>
      <div ref={question} tabIndex={-1} role="group" aria-label={t("front")} className={styles.face}>
        <p>
          <Words>{card.front}</Words>
        </p>
      </div>
      {isOpen ? (
        <>
          <div ref={answer} tabIndex={-1} role="group" aria-label={t("back")} className={styles.face} data-side="back">
            <p>
              <Words>{card.back}</Words>
            </p>
          </div>
          <p id="how-well">{t("howWell")}</p>
          <div role="group" aria-labelledby="how-well" className={styles.ratings}>
            {cardRatings.map((rating) => (
              <Button key={rating} variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void rate(rating)}>
                <span className={styles.rating}>
                  <span>{t(`ratings.${rating}`)}</span>
                  <span className={commerce.note}>{t("inDays", { count: cardBoxDays[boxAfter(card.box, rating)]! })}</span>
                </span>
              </Button>
            ))}
          </div>
        </>
      ) : (
        <div>
          <Button
            variant="primary"
            onPress={() => {
              flushSync(() => setIsOpen(true));
              answer.current?.focus();
            }}
          >
            {t("showBack")}
          </Button>
        </div>
      )}
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div>
        <Button onPress={() => onDone(false, repeated.current)}>{t("stop")}</Button>
      </div>
    </div>
  );
}

const everySubject = "all";

function AllCards({ changes }: { changes: ReturnType<typeof useChanges<Flashcard>> }) {
  const t = useTranslations("cards");
  const subjects = useStudentSubjects();
  const { values, change } = useFormDraft("flashcards", { typed: "", q: "", subject: everySubject });
  const { typed, q } = values;
  const subject = subjects.find(({ id }) => id === values.subject)?.id;
  const path = withQuery("/flashcards", { ...(q && { q }), ...(subject && { subject }) });
  return (
    <Section title={t("all")}>
      <form
        role="search"
        className={commerce.filters}
        onSubmit={(event) => {
          event.preventDefault();
          change({ q: typed.trim() });
        }}
      >
        {subjects.length > 1 && (
          <Select
            label={t("onlySubject")}
            placeholder={t("allSubjects")}
            options={[{ id: everySubject, label: t("allSubjects") }, ...subjects]}
            value={subject ?? everySubject}
            onChange={(id) => change({ subject: String(id) })}
          />
        )}
        <TextField type="search" label={t("search")} maxLength={100} value={typed} onChange={(text) => change({ typed: text, ...(!text && { q: "" }) })} />
        <div className={commerce.row}>
          <Button type="submit" variant="outline">
            {t("find")}
          </Button>
        </div>
      </form>
      <CardList
        key={path}
        path={path}
        changes={changes}
        isFiltered={q !== "" || subject !== undefined}
        belongs={({ front, back, subject: of }) => (!subject || of === subject) && (!q || `${front}\n${back}`.toLowerCase().includes(q.toLowerCase()))}
      />
    </Section>
  );
}

type CardListProps = { path: `/${string}`; changes: ReturnType<typeof useChanges<Flashcard>>; isFiltered: boolean; belongs: (card: Flashcard) => boolean };

function CardList({ path, changes, isFiltered, belongs }: CardListProps) {
  const t = useTranslations("cards");
  const pages = useOwnPages(path, flashcardsResponseSchema);
  // A changed card is judged again, and what the server found stays.
  const found = new Set(pages.items.map(({ id }) => id));
  const items = changes.in(pages.items).filter((card) => found.has(card.id) || belongs(card));
  return (
    <ListOfPages
      pages={{ ...pages, items }}
      label={t("all")}
      empty={<StateMessage kind="empty" title={t(isFiltered ? "noneFound" : "none")} {...(!isFiltered && { message: t("noneHelp") })} />}
    >
      {(card) => <CardLine key={card.id} card={card} onChanged={changes.put} onDeleted={changes.remove} />}
    </ListOfPages>
  );
}

function CardLine({ card, onChanged, onDeleted }: { card: Flashcard; onChanged: (card: Flashcard) => void; onDeleted: (id: string) => void }) {
  const t = useTranslations("cards");
  const locale = useLocale();
  const [isEditing, setIsEditing] = useState(false);
  const { send, isPending, failure, waitSeconds } = useRequest();
  const remove = async () => {
    const result = await send({ method: "DELETE", path: cardPath(card.id) });
    if (result?.ok) onDeleted(card.id);
  };
  if (isEditing) {
    return (
      <li>
        <CardForm item={`card ${card.id}`} card={card} start={card} onSaved={onChanged} onRead={onChanged} onClose={() => setIsEditing(false)} />
      </li>
    );
  }
  return (
    <li className={commerce.item}>
      <p className={`${commerce.name} ${commerce.words}`}>
        <Words>{card.front}</Words>
      </p>
      <details>
        <summary>{t("back")}</summary>
        <p className={commerce.words}>
          <Words>{card.back}</Words>
        </p>
      </details>
      <p className={commerce.note}>{card.dueOn <= hongKongToday() ? t("isDue") : t("comesBack", { date: shownDay(locale, momentOf(card.dueOn)) })}</p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div className={commerce.row}>
        <Button variant="outline" onPress={() => setIsEditing(true)}>
          {t("edit")}
        </Button>
        <Confirm label={t("delete")} question={t("deleteQuestion")} yes={t("deleteYes")} no={t("keep")} isBusy={isPending} onYes={() => void remove()} />
      </div>
    </li>
  );
}
