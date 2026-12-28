"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createThreadRequestSchema, type Board } from "../../contracts/community";
import { linkedPagePath } from "../../contracts/routes";
import { SaveForm } from "../account/save-form";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { cleanWords } from "../learning/words";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { useDraft } from "../publishing/use-draft";

/** Tags are typed in one field, with commas between them. */
export const tagsOf = (text: string) => [...new Set(text.split(/[,，、\n]/).map(cleanWords).filter(Boolean))];
/** The problem of any tag belongs to the one field. */
export const oneTagError = (errors: Record<string, string>): Record<string, string> => {
  const tag = Object.keys(errors).find((path) => path.startsWith("tags"));
  return tag ? { ...errors, tags: errors[tag]! } : errors;
};

type ThreadFormProps = { boards: readonly Board[]; board: Board; onClose: () => void };

/** Starts a thread. What is typed stays until it is sent or dropped. */
export function ThreadForm({ boards, board, onClose }: ThreadFormProps) {
  const t = useTranslations("community");
  const all = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const request = useRequest();
  const [newId] = useState(() => crypto.randomUUID() as string);
  const work = useDraft("community new thread", 0, { id: newId, boardId: board.id, title: "", body: "", tags: "" });
  const { form, change } = work;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const open = boards.filter(({ canPost }) => canPost);
  const chosen = open.find(({ id }) => id === form.boardId) ?? board;
  const send = async () => {
    const body = { id: form.id, boardId: chosen.id, title: cleanWords(form.title), body: cleanWords(form.body), tags: tagsOf(form.tags) };
    const checked = createThreadRequestSchema.safeParse(body);
    setErrors(checked.success ? {} : oneTagError(errorsOfInput(all, checked.error, body)));
    if (!checked.success) return;
    const result = await request.send({ method: "POST", path: "/community/threads", body, isKeyed: true });
    if (result?.ok) {
      work.drop();
      router.push(linkedPagePath(locale, "thread", { threadId: body.id }));
    } else if (result?.failure.code === "VALIDATION_FAILED") setErrors(oneTagError(errorsOfReply(all, result.failure.fields)));
  };
  return (
    <section aria-label={t("newThread")} className={commerce.box}>
      <p className={commerce.note}>{t("beforeWriting")}</p>
      <SaveForm
        request={request}
        errors={errors}
        onSave={() => void send()}
        saveLabel={t("post")}
        after={
          <div>
            <Button
              onPress={() => {
                work.drop();
                onClose();
              }}
            >
              {all("action.cancel")}
            </Button>
          </div>
        }
      >
        {open.length > 1 && <Select name="boardId" label={t("board")} placeholder={t("board")} options={open.map(({ id, title }) => ({ id, label: title[locale] }))} value={chosen.id} onChange={(id) => change({ boardId: String(id) })} />}
        <TextField autoFocus name="title" label={t("threadTitle")} maxLength={150} value={form.title} onChange={(title) => change({ title })} />
        <TextField name="body" label={t("text")} rows={7} maxLength={5000} value={form.body} onChange={(body) => change({ body })} />
        <TextField name="tags" label={t("tags")} optional={all("form.optional")} help={t("tagsHelp")} maxLength={200} value={form.tags} onChange={(tags) => change({ tags })} />
        <SlowMode board={chosen} />
      </SaveForm>
    </section>
  );
}

export function SlowMode({ board: { slowModeSeconds } }: { board: Board }) {
  const t = useTranslations("community");
  if (slowModeSeconds === 0) return null;
  return <p className={commerce.note}>{slowModeSeconds < 60 ? t("slowSeconds", { count: slowModeSeconds }) : t("slowMinutes", { count: Math.ceil(slowModeSeconds / 60) })}</p>;
}
