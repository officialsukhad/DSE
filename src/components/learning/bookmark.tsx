"use client";

import { useLocale } from "next-intl";
import { useState } from "react";
import { noteSchema, type Note, type NotePlace } from "../../contracts/learning";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { notePath } from "./note-form";

type BookmarkProps = {
  label: string;
  place: NotePlace;
  bookmark: Note | undefined;
  /** The bookmarks are read, so it is known whether there is one. */
  isReady: boolean;
  onAdded: (note: Note) => void;
  onRemoved: (id: string) => void;
};

/** Keeps a place in Saved Resources, or takes it out. */
export function Bookmark({ label, place, bookmark, isReady, onAdded, onRemoved }: BookmarkProps) {
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [id, setId] = useState(() => crypto.randomUUID());
  const change = async () => {
    if (bookmark) {
      const result = await send({ method: "DELETE", path: notePath(bookmark.id) });
      if (!result?.ok) return;
      onRemoved(bookmark.id);
      return setId(crypto.randomUUID());
    }
    const result = await send({
      method: "POST",
      path: withQuery("/notes", { locale }),
      body: { id, kind: "bookmark", text: null, colour: "yellow", folderId: null, place },
      reply: noteSchema,
      isKeyed: true,
    });
    if (result?.ok) onAdded(result.data);
  };
  return (
    <>
      <Button variant="outline" aria-pressed={bookmark !== undefined} isBusy={isPending} isDisabled={!isReady || waitSeconds > 0} onPress={() => void change()}>
        {label}
      </Button>
      {failure && <FormProblem failure={failure} waitSeconds={waitSeconds} />}
    </>
  );
}
