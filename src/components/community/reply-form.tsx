"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { createReplyRequestSchema, type Thread } from "../../contracts/community";
import { SaveForm } from "../account/save-form";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { useRequest } from "../identity/use-request";
import { cleanWords } from "../learning/words";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { useDraft } from "../publishing/use-draft";
import { SlowMode } from "./thread-form";

type ReplyFormProps = {
  thread: Thread;
  /** The reply it answers, or null for the thread itself. */
  parentId: string | null;
  onSent: (said: string) => void;
  onClose?: () => void;
};

export function ReplyForm({ thread, parentId, onSent, onClose }: ReplyFormProps) {
  const t = useTranslations("community");
  const all = useTranslations();
  const request = useRequest();
  const [newId, setNewId] = useState(() => crypto.randomUUID() as string);
  const work = useDraft(`community reply ${thread.id} ${parentId}`, 0, { id: newId, body: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const send = async () => {
    const body = { id: work.form.id, parentId, body: cleanWords(work.form.body) };
    const checked = createReplyRequestSchema.safeParse(body);
    setErrors(checked.success ? {} : errorsOfInput(all, checked.error, body));
    if (!checked.success) return;
    const result = await request.send({ method: "POST", path: `/community/threads/${encodeURIComponent(thread.id)}/replies`, body, isKeyed: true });
    if (result?.ok) {
      work.drop();
      setNewId(crypto.randomUUID());
      onClose?.();
      onSent(t("replySent"));
    } else if (result?.failure.code === "VALIDATION_FAILED") setErrors(errorsOfReply(all, result.failure.fields));
  };
  return (
    <SaveForm
      request={request}
      errors={errors}
      onSave={() => void send()}
      saveLabel={t("sendReply")}
      after={
        onClose && (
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
        )
      }
    >
      <TextField autoFocus={parentId !== null} name="body" label={t("yourReply")} rows={4} maxLength={5000} value={work.form.body} onChange={(body) => work.change({ body })} />
      <SlowMode board={thread.board} />
    </SaveForm>
  );
}
