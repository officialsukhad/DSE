"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import type { Note } from "../../contracts/learning";
import commerce from "../commerce/commerce.module.css";
import { Confirm } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { emptyCard } from "./card-form";
import { cardLength } from "./card-text";
import { MakeCard } from "./make-card";
import { NoteForm, notePath } from "./note-form";
import styles from "./notes.module.css";

type NoteCardProps = {
  note: Note;
  /** Where it belongs, such as a link to the page. */
  children?: ReactNode;
  isCurrent?: boolean;
  onChanged: (note: Note) => void;
  onDeleted: (id: string) => void;
};

/** One note, highlight or bookmark, as an `li`. */
export function NoteCard({ note, children, isCurrent = false, onChanged, onDeleted }: NoteCardProps) {
  const t = useTranslations("notes");
  const [isEditing, setIsEditing] = useState(false);
  const { send, isPending, failure, waitSeconds } = useRequest();
  const quote = note.place.kind === "document" ? note.place.quote : null;
  const remove = async () => {
    const result = await send({ method: "DELETE", path: notePath(note.id) });
    if (result?.ok) onDeleted(note.id);
  };
  return (
    <li id={`note-${note.id}`} className={styles.card} data-colour={note.colour} data-current={isCurrent || undefined}>
      {children}
      {quote && <blockquote className={styles.quote}>{quote}</blockquote>}
      {isEditing ? (
        <NoteForm item={`note ${note.id}`} note={note} start={note} onSaved={onChanged} onClose={() => setIsEditing(false)} />
      ) : (
        <>
          {note.text && <p className={commerce.words}>{note.text}</p>}
          <FormProblem failure={failure} waitSeconds={waitSeconds} />
          <div className={commerce.row}>
            {note.kind !== "bookmark" && (
              <Button variant="outline" onPress={() => setIsEditing(true)}>
                {t(note.text ? "edit" : "addWords")}
              </Button>
            )}
            <Confirm
              label={t(note.kind === "bookmark" ? "removeBookmark" : "delete")}
              question={t("deleteQuestion")}
              yes={t("deleteYes")}
              no={t("keep")}
              isBusy={isPending}
              onYes={() => void remove()}
            />
          </div>
          {note.kind !== "bookmark" && (note.text || quote) && (
            <MakeCard from={`note ${note.id}`} start={{ ...emptyCard, back: (note.text ?? quote ?? "").slice(0, cardLength), noteId: note.id }} />
          )}
        </>
      )}
    </li>
  );
}
