"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import type { z } from "zod";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { callApi } from "../identity/api-client";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import type { DraftWork } from "../publishing/use-draft";

type Kept = { id: string; version: number };
type Lists<Item> = { paths: readonly `/${string}`[]; reply: z.ZodType<{ items: Item[]; nextCursor: string | null }> };

/** Far more than anyone has. It only stops a list that never ends. */
const maximumPages = 60;

/** The newest version of something that has no request of its own. `gone` when no list has it, null when that is not known. */
export async function findNewest<Item extends Kept>({ paths, reply }: Lists<Item>, id: string): Promise<Item | "gone" | null> {
  for (const path of paths) {
    let cursor: string | undefined;
    for (let page = 0; page < maximumPages; page++) {
      const result = await callApi({ method: "GET", path: withQuery(path, { limit: "100", cursor }), reply });
      if (!result.ok) return null;
      const found = result.data.items.find((item) => item.id === id);
      if (found) return found;
      if (!result.data.nextCursor) break;
      cursor = result.data.nextCursor;
    }
  }
  return "gone";
}

type KeptSaveProps<Item> = {
  /** The one to change, or null for a new one. */
  existing: Item | null;
  /** The address of all of them, such as `/flashcards`. */
  path: `/${string}`;
  /** What each request has after its address. */
  query?: Record<string, string>;
  reply: z.ZodType<Item>;
  lists: Lists<Item>;
  onSaved: (item: Item) => void;
  onRead: (item: Item) => void;
};

/** Saves something small that a student wrote, and finds out what happened when it changed somewhere else. */
export function useKeptSave<Item extends Kept>({ existing, path, query = {}, reply, lists, onSaved, onRead }: KeptSaveProps<Item>) {
  const request = useRequest();
  const [isGone, setIsGone] = useState(false);
  const isNew = existing === null || isGone;
  /** `create` has the identifier that the page made. `change` goes with the version that was read. */
  const save = async (create: object | null, change: object) => {
    const result = await request.send(
      isNew
        ? { method: "POST", path: withQuery(path, query), body: create, reply, isKeyed: true }
        : { method: "PUT", path: withQuery(`${path}/${encodeURIComponent(existing.id)}`, query), body: { version: existing.version, ...change }, reply },
    );
    if (!result) return;
    if (result.ok) return onSaved(result.data);
    if (isNew) return;
    if (result.failure.code === "NOT_FOUND") return setIsGone(true);
    if (result.failure.code !== "CONFLICT") return;
    const newest = await findNewest(lists, existing.id);
    if (newest === "gone") setIsGone(true);
    else if (newest) onRead(newest);
  };
  return { ...request, isGone, save };
}

type KeptFormProps<Form extends object> = {
  work: DraftWork<Form>;
  request: ReturnType<typeof useKeptSave>;
  /** What the server has now, for when both have changed. */
  other: ReactNode;
  errors: Record<string, string>;
  label: string;
  /** Whether it may come back as a new one after it was deleted somewhere else. */
  canReturn?: boolean;
  onSave: () => void;
  /** Leave out where there is nothing to go back to. */
  onClose?: () => void;
  children: ReactNode;
};

/** The frame of such a form: what is wrong, both versions after a conflict, and the buttons. */
export function KeptForm<Form extends object>({ work, request, other, errors, label, canReturn = true, onSave, onClose, children }: KeptFormProps<Form>) {
  const t = useTranslations("kept");
  const all = useTranslations();
  const { failure, setFailure, waitSeconds, isPending, isGone } = request;
  const { isOutdated } = work;
  const choose = (choice: () => void) => () => {
    setFailure(null);
    choice();
  };
  return (
    <div className={commerce.box}>
      {isOutdated && !isGone && (
        <div role="alert" className={`${commerce.box} ${commerce.warning}`}>
          <strong>{t("changedElsewhere")}</strong>
          {other}
          <div className={commerce.row}>
            <Button variant="outline" onPress={choose(work.keepMine)}>
              {t("keepMine")}
            </Button>
            <Button variant="outline" onPress={choose(work.drop)}>
              {t("takeOther")}
            </Button>
          </div>
        </div>
      )}
      {isGone ? (
        <div role="alert" className={`${commerce.box} ${commerce.warning}`}>
          <p>{t(canReturn ? "deletedElsewhere" : "notHereAnyMore")}</p>
          {canReturn && (
            <div>
              <Button variant="outline" isBusy={isPending} onPress={onSave}>
                {t("saveAsNew")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <FormProblem failure={isOutdated ? null : failure} waitSeconds={waitSeconds} />
      )}
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          if (!isOutdated && !isGone) onSave();
        }}
      >
        {children}
        <div className={commerce.row}>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0 || isOutdated || isGone}>
            {label}
          </Button>
          {onClose && (
            <Button
              onPress={() => {
                work.drop();
                onClose();
              }}
            >
              {all("action.cancel")}
            </Button>
          )}
        </div>
      </Form>
    </div>
  );
}
