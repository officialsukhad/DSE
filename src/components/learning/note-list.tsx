"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { notesResponseSchema, type Note, type NotePlace } from "../../contracts/learning";
import { linkedPagePath } from "../../contracts/routes";
import { useOwnPages } from "../account/use-own-pages";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages } from "../commerce/parts";
import { NoteCard } from "./note-card";
import { shownTime } from "./time";
import type { useChanges } from "./use-notes";

type NoteListProps = {
  path: `/${string}`;
  label: string;
  empty: React.ReactNode;
  changes: ReturnType<typeof useChanges<Note>>;
  /** Whether a changed note still belongs here. */
  belongs: (note: Note) => boolean;
};

/** Notes that come in pages. Give it a `key` with its path. */
export function NoteList({ path, label, empty, changes, belongs }: NoteListProps) {
  const pages = useOwnPages(path, notesResponseSchema);
  return (
    <ListOfPages pages={{ ...pages, items: changes.in(pages.items).filter(belongs) }} label={label} empty={empty}>
      {(note) => (
        <NoteCard key={note.id} note={note} onChanged={changes.put} onDeleted={changes.remove}>
          <PlaceLink note={note} />
        </NoteCard>
      )}
    </ListOfPages>
  );
}

export function placePath(locale: string, place: NotePlace) {
  switch (place.kind) {
    case "none":
      return null;
    case "lesson":
      return withQuery(linkedPagePath(locale as "en", "lesson", { courseId: place.courseId, lessonId: place.lessonId }) as `/${string}`, {
        ...(place.atSeconds !== null && { at: String(place.atSeconds) }),
      });
    case "document":
      return withQuery(linkedPagePath(locale as "en", "reader", { documentId: place.documentId }) as `/${string}`, {
        number: String(place.number),
        page: String(place.page),
      });
  }
}

/** Where the note was written. It opens only while the student has the course. */
function PlaceLink({ note: { place, placeTitle, canOpenPlace } }: { note: Note }) {
  const t = useTranslations("notebook");
  const locale = useLocale();
  if (place.kind === "none") return null;
  const where =
    place.kind === "document"
      ? t("inDocument", { title: placeTitle ?? "", page: place.page })
      : place.atSeconds === null
        ? (placeTitle ?? "")
        : t("inVideo", { title: placeTitle ?? "", time: shownTime(place.atSeconds) });
  return canOpenPlace ? (
    <Link href={placePath(locale, place)!}>{where}</Link>
  ) : (
    <p className={commerce.note}>
      {where} · {t("closed")}
    </p>
  );
}
