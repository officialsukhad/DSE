"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { Note, NotePlace } from "../../contracts/learning";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { NoteCard } from "./note-card";
import { NoteForm } from "./note-form";
import styles from "./learning.module.css";
import { shownTime } from "./time";
import type { useNotes } from "./use-notes";

type LessonNotesProps = {
  list: ReturnType<typeof useNotes>;
  place: Extract<NotePlace, { kind: "lesson" }>;
  /** Where the video is, if there is one. */
  now?: { seconds: number; goTo: (seconds: number) => void };
};

const timeOf = ({ place }: Note) => (place.kind === "lesson" ? place.atSeconds : null);

/** The student's own notes on a lesson, in the order of the video. */
export function LessonNotes({ list, place, now }: LessonNotesProps) {
  const t = useTranslations("study");
  const all = useTranslations();
  /** The moment stays while the video goes on. */
  const [writingAt, setWritingAt] = useState<{ seconds: number | null } | null>(null);
  const item = `note new lesson ${place.lessonId}`;
  const notes = list.notes?.filter(({ kind }) => kind !== "bookmark").toSorted((a, b) => (timeOf(a) ?? -1) - (timeOf(b) ?? -1));
  return (
    <div className={styles.stack}>
      {writingAt ? (
        <NoteForm
          item={item}
          note={null}
          start={{ kind: "note", colour: "yellow", place: { ...place, atSeconds: writingAt.seconds } }}
          onSaved={list.put}
          onClose={() => setWritingAt(null)}
        />
      ) : (
        <div>
          <Button variant="outline" onPress={() => setWritingAt({ seconds: now ? now.seconds : null })}>
            {now ? t("writeNoteAt", { time: shownTime(now.seconds) }) : t("writeNote")}
          </Button>
        </div>
      )}
      {list.hasFailed && (
        <div role="alert" className={commerce.row}>
          <p>{all("reader.notesFailed")}</p>
          <Button variant="outline" onPress={list.reload}>
            {all("action.tryAgain")}
          </Button>
        </div>
      )}
      {notes && notes.length === 0 && <p className={commerce.note}>{t("noNotes")}</p>}
      {notes && notes.length > 0 && (
        <ul aria-label={t("myNotes")} className={commerce.list}>
          {notes.map((note) => {
            const at = timeOf(note);
            return (
              <NoteCard key={note.id} note={note} onChanged={list.put} onDeleted={list.remove}>
                {at !== null && now && (
                  <div>
                    <Button onPress={() => now.goTo(at)}>{t("playFrom", { time: shownTime(at) })}</Button>
                  </div>
                )}
              </NoteCard>
            );
          })}
        </ul>
      )}
    </div>
  );
}
