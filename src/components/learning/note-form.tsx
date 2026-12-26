"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { foldersResponseSchema, noteColours, noteSchema, type Note, type NotePlace } from "../../contracts/learning";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { callApi } from "../identity/api-client";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { useDraft } from "../publishing/use-draft";
import styles from "./notes.module.css";
import { cleanWords } from "./words";

export const notePath = (id: string): `/${string}` => `/notes/${encodeURIComponent(id)}`;

export type NoteStart = Pick<Note, "kind" | "colour"> & { place: NotePlace };
type NoteFormProps = {
  /** What is typed is kept under this name until it is saved. */
  item: string;
  /** The note to change, or how a new one starts. */
  note: Note | null;
  start: NoteStart;
  onSaved: (note: Note) => void;
  onClose: () => void;
};

const noFolder = "none";

/** Writes a note. The page never says that it is saved before the server does. */
export function NoteForm({ item, note, start, onSaved, onClose }: NoteFormProps) {
  const t = useTranslations("notes");
  const all = useTranslations();
  const locale = useLocale();
  const [newId] = useState(() => crypto.randomUUID() as string);
  const work = useDraft(item, note?.version ?? 0, {
    id: note?.id ?? newId,
    text: note?.text ?? "",
    colour: note?.colour ?? start.colour,
    folderId: note?.folderId ?? null,
    // Where the words were when they were started, also after turning the page.
    place: note?.place ?? start.place,
  });
  const { form, change, isOutdated } = work;
  const { send, isPending, failure, setFailure, waitSeconds } = useRequest();
  const { data: folders } = useOwn("/note-folders", foldersResponseSchema);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isGone, setIsGone] = useState(false);
  const kind = note?.kind ?? start.kind;

  const save = async (asNew = note === null) => {
    const words = cleanWords(form.text);
    if (kind === "note" && !words) return setErrors({ text: all("form.required") });
    setErrors({});
    const body = { kind, text: words || null, colour: form.colour, folderId: form.folderId };
    // A deleted note comes back as another one.
    const id = isGone ? crypto.randomUUID() : form.id;
    const result = await send(
      asNew
        ? { method: "POST", path: withQuery("/notes", { locale }), body: { id, ...body, place: form.place }, reply: noteSchema, isKeyed: true }
        : { method: "PUT", path: withQuery(notePath(id), { locale }), body: { version: note!.version, ...body }, reply: noteSchema },
    );
    if (!result) return;
    if (result.ok) {
      work.drop();
      onSaved(result.data);
      return onClose();
    }
    if (asNew) return;
    if (result.failure.code === "NOT_FOUND") setIsGone(true);
    if (result.failure.code === "CONFLICT") {
      const newest = await callApi({ method: "GET", path: withQuery(notePath(id), { locale }), reply: noteSchema });
      if (newest.ok) onSaved(newest.data);
    }
  };
  return (
    <div className={commerce.box}>
      {isOutdated && note && (
        <div role="alert" className={`${commerce.box} ${commerce.warning}`}>
          <strong>{t("changedElsewhere")}</strong>
          <p className={commerce.words}>{note.text ?? t("noWords")}</p>
          <div className={commerce.row}>
            <Button
              variant="outline"
              onPress={() => {
                setFailure(null);
                work.keepMine();
              }}
            >
              {t("keepMine")}
            </Button>
            <Button
              variant="outline"
              onPress={() => {
                setFailure(null);
                work.drop();
              }}
            >
              {t("takeOther")}
            </Button>
          </div>
        </div>
      )}
      {isGone ? (
        <div role="alert" className={`${commerce.box} ${commerce.warning}`}>
          <p>{t("deletedElsewhere")}</p>
          <div>
            <Button variant="outline" isBusy={isPending} onPress={() => void save(true)}>
              {t("saveAsNew")}
            </Button>
          </div>
        </div>
      ) : (
        <FormProblem failure={isOutdated ? null : failure} waitSeconds={waitSeconds} />
      )}
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isOutdated && !isGone) void save();
        }}
      >
        <TextField
          name="text"
          rows={4}
          maxLength={10_000}
          autoFocus
          label={t("words")}
          {...(kind !== "note" && { optional: all("form.optional") })}
          value={form.text}
          onChange={(text) => change({ text })}
        />
        <ColourChoice value={form.colour} onChange={(colour) => change({ colour })} />
        {folders && folders.items.length > 0 && (
          <Select
            label={t("folder")}
            placeholder={t("noFolder")}
            options={[{ id: noFolder, label: t("noFolder") }, ...folders.items.map(({ id, name }) => ({ id, label: name }))]}
            value={form.folderId ?? noFolder}
            onChange={(id) => change({ folderId: id === noFolder ? null : String(id) })}
          />
        )}
        <div className={commerce.row}>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0 || isOutdated || isGone}>
            {t("save")}
          </Button>
          <Button
            onPress={() => {
              work.drop();
              onClose();
            }}
          >
            {all("action.cancel")}
          </Button>
        </div>
      </Form>
    </div>
  );
}

type Colour = Note["colour"];

/** Each colour has its name, for those who do not see it. */
function ColourChoice({ value, onChange }: { value: Colour; onChange: (colour: Colour) => void }) {
  const t = useTranslations("notes");
  const name = useId();
  return (
    <fieldset className={styles.colours}>
      <legend>{t("colour")}</legend>
      {noteColours.map((colour) => (
        <label key={colour}>
          <input type="radio" name={name} checked={value === colour} onChange={() => onChange(colour)} />
          <span className={styles.colour} data-colour={colour} aria-hidden="true" />
          {t(`colours.${colour}`)}
        </label>
      ))}
    </fieldset>
  );
}
