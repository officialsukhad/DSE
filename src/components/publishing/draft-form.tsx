"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import type { z } from "zod";
import type { FieldError } from "../../contracts/api";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { errorsOf, focusField, ProblemList } from "./problem-list";
import type { Problem } from "./problems";
import styles from "./publishing.module.css";
import { useDraftSize, type DraftWork } from "./use-draft";

type DraftFormProps<Form, Item extends { version: number }> = {
  work: DraftWork<Form>;
  /** How the draft is saved, and what the server answers. */
  request: (content: unknown) => { method: "POST" | "PUT"; path: `/${string}`; body: unknown; isKeyed?: boolean };
  reply: z.ZodType<Item>;
  /** The draft to send, or what keeps it from being saved. */
  check: (form: Form) => { content: unknown } | { problems: Problem[] };
  /** The same from the server's reply. */
  refused: (fields: readonly FieldError[]) => Problem[];
  onSaved: (item: Item) => void;
  /** Reads the item again, after someone else has changed it. */
  onOutdated?: () => void;
  /** Puts the field on the page, if only a part of the form is shown. */
  reveal?: (name: string) => void;
  children: ReactNode;
};

/** Saves a draft. Whatever goes wrong, the typed text stays. */
export function DraftForm<Form, Item extends { version: number }>({
  work,
  request,
  reply,
  check,
  refused,
  onSaved,
  onOutdated,
  reveal,
  children,
}: DraftFormProps<Form, Item>) {
  const t = useTranslations("publishing");
  const [problems, setProblems] = useState<Problem[]>([]);
  // The same object until the next try. A new one at every letter would move the cursor back to the first error.
  const errors = useMemo(() => errorsOf(problems), [problems]);
  const [said, setSaid] = useState("");
  const { send, isPending, failure, setFailure, waitSeconds } = useRequest();
  const { form, isChanged, isOutdated } = work;
  const size = useDraftSize(form);

  const save = async () => {
    setSaid("");
    const checked = check(form);
    if ("problems" in checked) return setProblems(checked.problems);
    setProblems([]);
    const result = await send({ ...request(checked.content), reply });
    if (!result) return;
    if (result.ok) {
      work.saved(form, result.data.version);
      onSaved(result.data);
      return setSaid(t("saved"));
    }
    if (result.failure.code === "VALIDATION_FAILED") setProblems(refused(result.failure.fields));
    if (result.failure.code === "CONFLICT") onOutdated?.();
  };
  const open = (name: string) => {
    flushSync(() => reveal?.(name));
    focusField(name);
  };
  return (
    <>
      {isOutdated && (
        <div role="alert" className={`${styles.box} ${styles.warning}`}>
          <strong>{t("conflictTitle")}</strong>
          <p>{t("conflict")}</p>
          <div className={styles.row}>
            <Button
              variant="outline"
              onPress={() => {
                work.keepMine();
                setFailure(null);
                setSaid(t("minePrepared"));
              }}
            >
              {t("keepMine")}
            </Button>
            <Button
              onPress={() => {
                work.drop();
                setFailure(null);
                setProblems([]);
                setSaid("");
              }}
            >
              {t("takeTheirs")}
            </Button>
          </div>
        </div>
      )}
      <FormProblem failure={isOutdated || problems.length > 0 ? null : failure} waitSeconds={waitSeconds} />
      <ProblemList title={t("checkThese")} problems={problems} onOpen={open} />
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isOutdated && size !== "tooLarge") void save();
        }}
      >
        {children}
        {size !== "fits" && (
          <p role="status" className={`${styles.box} ${styles.warning}`}>
            {t(size === "tooLarge" ? "tooLarge" : "nearlyTooLarge")}
          </p>
        )}
        <div className={styles.row}>
          <Button
            type="submit"
            variant="primary"
            isBusy={isPending}
            isDisabled={waitSeconds > 0 || isOutdated || size === "tooLarge"}
          >
            {t("save")}
          </Button>
          <p role="status" className={styles.note}>
            {isChanged ? (isOutdated ? "" : said === t("minePrepared") ? said : t("unsaved")) : said || t("noChanges")}
          </p>
        </div>
      </Form>
    </>
  );
}
