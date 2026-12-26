"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import type { FieldError } from "../../contracts/api";
import type { contentActions, CourseAction } from "../../contracts/publishing";
import { shownMoment } from "../catalogue/format";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { ConfirmIdentity, needsConfirming } from "../identity/confirm-identity";
import { decisionDraft } from "../identity/drafts";
import { FormProblem } from "../identity/form-problem";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { momentOf } from "./form-values";
import { ProblemList } from "./problem-list";
import type { Problem } from "./problems";
import styles from "./publishing.module.css";

export type Action = CourseAction | (typeof contentActions)[number];
type Item = { id: string; version: number; working: { publishAt: string | null } | null };

type ActionPanelProps<Reply extends Item> = {
  item: Reply;
  actions: readonly Action[];
  path: `/${string}`;
  reply: z.ZodType<Reply>;
  /** Something typed is not saved, so an action would be about an older text. */
  isUnsaved?: boolean;
  /** What visitors need and is still missing. */
  missing?: () => Problem[];
  refused: (fields: readonly FieldError[]) => Problem[];
  onOpenProblem?: (name: string) => void;
  /** More about what withdrawing does. */
  withdrawNote?: string;
  /** More about what publishing does. */
  publishNote?: string;
  onDone: (item: Reply) => void;
  onOutdated: () => void;
};

const needsNote = ["return", "withdraw"];
/** These show the item to visitors, or send it on the way there. */
const needsReady = ["submit", "approve", "publish"];

/** The buttons for what this person can do now, as the server says. */
export function ActionPanel<Reply extends Item>({
  item,
  actions,
  path,
  reply,
  isUnsaved = false,
  missing,
  refused,
  onOpenProblem,
  withdrawNote,
  publishNote,
  onDone,
  onOutdated,
}: ActionPanelProps<Reply>) {
  const t = useTranslations("publishing");
  const locale = useLocale();
  const request = useRequest();
  const all = useStore(decisionDraft);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [said, setSaid] = useState("");
  const [last, setLast] = useState<Record<string, unknown> | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const { failure, isPending, waitSeconds } = request;
  // One left open for another item is not for this one.
  const draft = all.on === item.id ? all : decisionDraft.initial;
  const isOpen = draft.action !== "" && actions.some((action) => action === draft.action);

  useEffect(() => {
    // The pressed button is often gone afterwards.
    if (said) status.current?.focus();
  }, [said]);

  const send = async (body: Record<string, unknown>) => {
    setLast(body);
    const result = await request.send({ method: "POST", path, body, reply, isKeyed: true });
    if (!result) return;
    if (result.ok) {
      decisionDraft.reset();
      const at = body.action === "publish" ? result.data.working?.publishAt : null;
      setSaid(at ? t("scheduled", { date: shownMoment(locale, at) }) : t(`done.${body.action as Action}`));
      return onDone(result.data);
    }
    if (result.failure.code === "VALIDATION_FAILED") {
      // The form stays only for its own fields.
      const { fields } = result.failure;
      setProblems(refused(fields.filter(({ path }) => path !== "note" && path !== "publishAt")));
    }
    if (result.failure.code === "CONFLICT") onOutdated();
  };
  const start = (action: Action) => {
    setSaid("");
    setErrors({});
    request.setFailure(null);
    const found = needsReady.includes(action) ? (missing?.() ?? []) : [];
    setProblems(found);
    if (found.length > 0) return;
    if (needsNote.includes(action) || action === "publish") {
      return decisionDraft.set({ ...decisionDraft.initial, on: item.id, action });
    }
    void send({ action, version: item.version });
  };
  const decide = () => {
    const { action, note, isLater, time } = draft;
    const { version } = item;
    if (needsNote.includes(action)) {
      if (!note.trim()) return setErrors({ note: t("noteMissing") });
      setErrors({});
      return void send({ action, version, note: note.trim() });
    }
    const publishAt = isLater ? momentOf(time) : null;
    if (isLater && (!publishAt || Date.parse(publishAt) <= Date.now())) return setErrors({ publishAt: t("timeMissing") });
    setErrors({});
    void send({ action, version, publishAt });
  };

  if (needsConfirming(failure)) {
    return <ConfirmIdentity request={request} onConfirmed={() => last && void send({ ...last, version: item.version })} />;
  }
  const offered = actions.filter((action) => action !== "restore");
  return (
    <div className={styles.stack}>
      <FormProblem failure={problems.length > 0 ? null : failure} waitSeconds={waitSeconds} />
      <ProblemList title={t("missing")} problems={problems} onOpen={onOpenProblem} />
      {isOpen ? (
        <Form
          key={draft.action}
          errors={errors}
          onSubmit={(event) => {
            event.preventDefault();
            decide();
          }}
        >
          {draft.action === "publish" ? (
            <>
              {publishNote && <p className={`${styles.box} ${styles.warning}`}>{publishNote}</p>}
              <Select
                name="when"
                label={t("when")}
                placeholder={t("choose")}
                autoFocus
                options={[
                  { id: "now", label: t("now") },
                  { id: "later", label: t("later") },
                ]}
                value={draft.isLater ? "later" : "now"}
                onChange={(key) => decisionDraft.set({ ...draft, isLater: key === "later" })}
              />
              {draft.isLater && (
                <TextField
                  name="publishAt"
                  type="datetime-local"
                  label={t("publishTime")}
                  value={draft.time}
                  onChange={(time) => decisionDraft.set({ ...draft, time })}
                />
              )}
            </>
          ) : (
            <>
              {draft.action === "withdraw" && <p>
                  {t("withdrawIntro")} {withdrawNote}
                </p>}
              <TextField
                name="note"
                autoFocus
                rows={4}
                maxLength={1000}
                label={t(draft.action === "return" ? "comments" : "withdrawReason")}
                {...(draft.action === "withdraw" && { help: t("reasonHelp") })}
                value={draft.note}
                onChange={(note) => decisionDraft.set({ ...draft, note })}
              />
            </>
          )}
          <div className={styles.row}>
            <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
              {t(`action.${draft.action as Action}`)}
            </Button>
            <Button onPress={() => decisionDraft.reset()}>{t("cancel")}</Button>
          </div>
        </Form>
      ) : (
        offered.length > 0 && (
          <>
            {isUnsaved && <p className={styles.note}>{t("saveFirst")}</p>}
            <div className={styles.row}>
              {offered.map((action) => (
                <Button
                  key={action}
                  variant="outline"
                  isBusy={isPending}
                  isDisabled={isUnsaved || waitSeconds > 0}
                  onPress={() => start(action)}
                >
                  {t(`action.${action}`)}
                </Button>
              ))}
            </div>
          </>
        )
      )}
      <p ref={status} role="status" tabIndex={-1} className={styles.said}>
        {said}
      </p>
    </div>
  );
}
