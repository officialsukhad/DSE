"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { folderSchema, foldersResponseSchema, type Note } from "../../contracts/learning";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Confirm, PageFrame, Said, Section } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import type { Failure } from "../identity/api-client";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { NoteForm, type NoteStart } from "./note-form";
import { NoteList } from "./note-list";
import { useChanges } from "./use-notes";

/** P25. The student's notes and highlights. Bookmarks are in Saved Resources. */
export function NotebookPage() {
  return useWorkspaceViewer() ? <Notebook /> : null;
}

/** P34. Pages and lessons that the student has kept. */
export function SavedPage() {
  const t = useTranslations("notebook");
  const locale = useLocale();
  const changes = useChanges<Note>();
  if (!useWorkspaceViewer()) return null;
  return (
    <PageFrame title={t("savedTitle")} intro={t("savedIntro")}>
      <NoteList
        path={withQuery("/notes", { locale, kind: "bookmark" })}
        label={t("savedTitle")}
        empty={<StateMessage kind="empty" title={t("nothingSaved")} message={t("nothingSavedHelp")} />}
        changes={changes}
        belongs={() => true}
      />
    </PageFrame>
  );
}

const everything = "all";
const freeNote: NoteStart = { kind: "note", colour: "yellow", place: { kind: "none" } };

function Notebook() {
  const t = useTranslations("notebook");
  const locale = useLocale();
  const { values, change } = useFormDraft("notebook", { kind: "note" as "note" | "highlight", folderId: everything, typed: "", q: "" });
  const { kind, folderId, typed, q } = values;
  const changes = useChanges<Note>();
  const folders = useOwn("/note-folders", foldersResponseSchema);
  const [isWriting, setIsWriting] = useState(false);
  const [listsRead, setListsRead] = useState(0);
  const items = folders.data?.items ?? [];
  // A folder that was deleted somewhere else is no filter.
  const folder = items.find(({ id }) => id === folderId);
  const path = withQuery("/notes", { locale, kind, ...(folder && { folderId: folder.id }), ...(q && { q }) });
  const isFiltered = folder !== undefined || q !== "";
  return (
    <PageFrame title={t("title")} intro={t("intro")}>
      {isWriting ? (
        <NoteForm
          item="note new notebook"
          note={null}
          start={freeNote}
          onSaved={(note) => {
            changes.put(note);
            change({ kind: "note" });
            void folders.reload();
          }}
          onClose={() => setIsWriting(false)}
        />
      ) : (
        <div>
          <Button variant="primary" onPress={() => setIsWriting(true)}>
            {t("write")}
          </Button>
        </div>
      )}
      <form
        role="search"
        className={commerce.filters}
        onSubmit={(event) => {
          event.preventDefault();
          change({ q: typed.trim() });
        }}
      >
        <Select
          label={t("show")}
          placeholder={t("show")}
          options={(["note", "highlight"] as const).map((id) => ({ id, label: t(`kinds.${id}`) }))}
          value={kind}
          onChange={(value) => change({ kind: value as "note" })}
        />
        {items.length > 0 && (
          <Select
            label={t("folder")}
            placeholder={t("allFolders")}
            options={[{ id: everything, label: t("allFolders") }, ...items.map(({ id, name, notes }) => ({ id, label: t("folderWith", { name, count: notes }) }))]}
            value={folder?.id ?? everything}
            onChange={(value) => change({ folderId: String(value) })}
          />
        )}
        <TextField
          type="search"
          label={t("search")}
          maxLength={100}
          value={typed}
          onChange={(text) => change({ typed: text, ...(!text && { q: "" }) })}
        />
        <div className={commerce.row}>
          <Button type="submit" variant="outline">
            {t("find")}
          </Button>
        </div>
      </form>
      <NoteList
        key={`${path} ${listsRead}`}
        path={path}
        label={t(`kinds.${kind}`)}
        empty={
          <StateMessage kind="empty" title={t(isFiltered ? "noneFound" : `nothing.${kind}`)} {...(!isFiltered && { message: t(`nothingHelp.${kind}`) })} />
        }
        changes={changes}
        belongs={(note) =>
          note.kind === kind && (!folder || note.folderId === folder.id) && (!q || !note.text || note.text.toLowerCase().includes(q.toLowerCase()) || note.place.kind === "document")
        }
      />
      <Folders
        folders={folders.data?.items ?? null}
        failure={folders.failure}
        onChanged={() => void folders.reload()}
        onDeleted={() => {
          changes.forget();
          setListsRead((count) => count + 1);
          void folders.reload();
        }}
      />
    </PageFrame>
  );
}

type Folder = { id: string; name: string; notes: number };
type FoldersProps = { folders: Folder[] | null; failure: Failure | null; onChanged: () => void; onDeleted: () => void };

const folderPath = (id: string): `/${string}` => `/note-folders/${encodeURIComponent(id)}`;

function Folders({ folders, failure, onChanged, onDeleted }: FoldersProps) {
  const t = useTranslations("notebook");
  const request = useRequest();
  const [editing, setEditing] = useState<string | null>(null);
  const [newId, setNewId] = useState(() => crypto.randomUUID() as string);
  const [said, setSaid] = useState("");
  const remove = async (folder: Folder) => {
    setSaid("");
    const result = await request.send({ method: "DELETE", path: folderPath(folder.id) });
    if (!result?.ok) return;
    setSaid(t("folderDeleted", { name: folder.name }));
    onDeleted();
  };
  const saved = (name: string) => {
    setEditing(null);
    setNewId(crypto.randomUUID());
    setSaid(t("folderSaved", { name }));
    onChanged();
  };
  return (
    <Section title={t("folders")}>
      <FormProblem failure={request.failure ?? failure} waitSeconds={request.waitSeconds} />
      <Said>{said}</Said>
      {folders && folders.length > 0 && (
        <ul aria-label={t("folders")} className={commerce.list}>
          {folders.map((folder) => (
            <li key={folder.id} className={commerce.item}>
              {editing === folder.id ? (
                <FolderForm id={folder.id} name={folder.name} onSaved={saved} onClose={() => setEditing(null)} />
              ) : (
                <div className={commerce.itemHead}>
                  <span className={commerce.name}>{t("folderWith", { name: folder.name, count: folder.notes })}</span>
                  <div className={commerce.row}>
                    <Button variant="outline" aria-label={`${t("rename")}: ${folder.name}`} onPress={() => setEditing(folder.id)}>
                      {t("rename")}
                    </Button>
                    <Confirm
                      label={t("deleteFolder", { name: folder.name })}
                      question={t("deleteFolderQuestion")}
                      yes={t("deleteFolderYes")}
                      no={t("keepFolder")}
                      isBusy={request.isPending}
                      onYes={() => void remove(folder)}
                    />
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing === "new" ? (
        <FolderForm id={newId} name="" onSaved={saved} onClose={() => setEditing(null)} />
      ) : (
        folders &&
        folders.length < 100 && (
          <div>
            <Button variant="outline" onPress={() => setEditing("new")}>
              {t("newFolder")}
            </Button>
          </div>
        )
      )}
    </Section>
  );
}

function FolderForm({ id, name, onSaved, onClose }: { id: string; name: string; onSaved: (name: string) => void; onClose: () => void }) {
  const t = useTranslations();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const draft = useFormDraft(`folder ${name ? id : "new"}`, { name });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const wanted = draft.values.name.trim();
    if (!wanted) return setErrors({ folderName: t("form.required") });
    setErrors({});
    const result = await send({ method: "PUT", path: folderPath(id), body: { name: wanted }, reply: folderSchema });
    if (!result?.ok) return;
    draft.reset();
    onSaved(wanted);
  };
  return (
    <Form
      errors={errors}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <TextField autoFocus name="folderName" maxLength={100} label={t("notebook.folderName")} value={draft.values.name} onChange={(value) => draft.change({ name: value })} />
      <div className={commerce.row}>
        <Button type="submit" variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0}>
          {t("notebook.saveFolder")}
        </Button>
        <Button
          onPress={() => {
            draft.reset();
            onClose();
          }}
        >
          {t("action.cancel")}
        </Button>
      </div>
    </Form>
  );
}
