"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { flashcardSchema, flashcardsResponseSchema, type Flashcard } from "../../contracts/assessment";
import commerce from "../commerce/commerce.module.css";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useDraft } from "../publishing/use-draft";
import { cardLength } from "./card-text";
import { KeptForm, useKeptSave } from "./kept-form";
import { useStudentSubjects } from "./use-student-subjects";
import { cleanWords } from "./words";

export type CardStart = Pick<Flashcard, "front" | "back" | "subject" | "topic" | "noteId">;
export const emptyCard: CardStart = { front: "", back: "", subject: null, topic: null, noteId: null };
export const cardLists = { paths: ["/flashcards"] as const, reply: flashcardsResponseSchema };

type CardFormProps = {
  /** What is typed is kept under this name until it is saved. */
  item: string;
  card: Flashcard | null;
  start: CardStart;
  onSaved: (card: Flashcard) => void;
  /** Someone's other device has changed it. */
  onRead?: (card: Flashcard) => void;
  onClose: () => void;
};

const noSubject = "none";

/** Writes a flashcard. */
export function CardForm({ item, card, start, onSaved, onRead = () => {}, onClose }: CardFormProps) {
  const t = useTranslations("cards");
  const all = useTranslations();
  const subjects = useStudentSubjects();
  const [newId] = useState(() => crypto.randomUUID() as string);
  const from = card ?? start;
  const work = useDraft(item, card?.version ?? 0, { id: newId, front: from.front, back: from.back, subject: from.subject });
  const { form, change } = work;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const request = useKeptSave({
    existing: card,
    path: "/flashcards",
    reply: flashcardSchema,
    lists: cardLists,
    onRead,
    onSaved(saved) {
      work.drop();
      onSaved(saved);
      onClose();
    },
  });
  const save = () => {
    const front = cleanWords(form.front);
    const back = cleanWords(form.back);
    const problems = { ...(!front && { front: all("form.required") }), ...(!back && { back: all("form.required") }) };
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    // The topic belongs to the subject it came with.
    const text = { front, back, subject: form.subject, topic: form.subject === from.subject ? from.topic : null };
    void request.save({ id: form.id, ...text, noteId: from.noteId }, text);
  };
  const named = form.subject && !subjects.some(({ id }) => id === form.subject) ? [{ id: form.subject, label: form.subject }] : [];
  return (
    <KeptForm
      work={work}
      request={request}
      errors={errors}
      label={t("save")}
      onSave={save}
      onClose={onClose}
      other={
        card && (
          <>
            <p className={commerce.words}>{card.front}</p>
            <p className={commerce.words}>{card.back}</p>
          </>
        )
      }
    >
      <TextField autoFocus name="front" rows={3} maxLength={cardLength} label={t("front")} help={t("frontHelp")} value={form.front} onChange={(front) => change({ front })} />
      <TextField name="back" rows={3} maxLength={cardLength} label={t("back")} value={form.back} onChange={(back) => change({ back })} />
      {subjects.length + named.length > 0 && (
        <Select
          label={t("subject")}
          placeholder={t("noSubject")}
          options={[{ id: noSubject, label: t("noSubject") }, ...named, ...subjects]}
          value={form.subject ?? noSubject}
          onChange={(id) => change({ subject: id === noSubject ? null : String(id) })}
        />
      )}
    </KeptForm>
  );
}
