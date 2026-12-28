"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { I18nProvider } from "react-aria-components";
import type { z } from "zod";
import { useOwnPages } from "../account/use-own-pages";
import { Button } from "../controls/button";
import type { Failure } from "../identity/api-client";
import { failureWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { showInOrder } from "../states/in-order";
import { Loading, Skeleton } from "../states/loading";
import { StateMessage } from "../states/state-message";
import styles from "./commerce.module.css";
import { shownCents } from "./money";

type PageFrameProps = {
  title: string;
  intro?: ReactNode;
  back?: { href: string; label: string };
  isWide?: boolean;
  isLoading?: boolean;
  failure?: Failure | null;
  onRetry?: () => void;
  children?: ReactNode;
};

/** The heading of a page, and what stands in for the rest while it is read or cannot be. */
export function PageFrame({ title, intro, back, isWide = false, isLoading = false, failure = null, onRetry, children }: PageFrameProps) {
  const t = useTranslations();
  const retry = onRetry && (
    <Button variant="outline" onPress={onRetry}>
      {t("action.tryAgain")}
    </Button>
  );
  return (
    <I18nProvider locale={useLocale()}>
      <div className={`${styles.page} ${isWide ? styles.wide : ""}`}>
        <div className={styles.heading}>
          {back && (
            <p>
              <Link href={back.href}>{back.label}</Link>
            </p>
          )}
          <h1 tabIndex={-1}>{title}</h1>
          {intro && !isLoading && !failure && (typeof intro === "string" ? <p className={styles.note}>{intro}</p> : intro)}
        </div>
        <Loading
          isLoading={isLoading}
          label={t("a11y.loadingContent")}
          placeholder={<Skeleton height="18rem" />}
          slow={
            <>
              {t("state.slow")}
              {retry}
            </>
          }
        >
          {failure ? (
            <StateMessage
              kind={failure.code === "NOT_FOUND" ? "unavailable" : "error"}
              {...failureWording(t, failure)}
              {...(failure.code !== "NOT_FOUND" && { actions: retry })}
            />
          ) : (
            <div ref={showInOrder} className={styles.stack}>
              {children}
            </div>
          )}
        </Loading>
      </div>
    </I18nProvider>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.section}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

type ListProps<Item> = {
  /** Names the list for a screen reader. */
  label: string;
  empty: ReactNode;
  /** Stands over the items, such as an action on all of them. */
  above?: (items: Item[]) => ReactNode;
  children: (item: Item) => ReactNode;
};

type OwnListProps<Item> = ListProps<Item> & {
  path: `/${string}`;
  reply: z.ZodType<{ items: Item[]; nextCursor: string | null }>;
};

/** A list that comes in pages. The items are `li` elements. Give it a `key` when its address can change. */
export function OwnList<Item>({ path, reply, ...props }: OwnListProps<Item>) {
  return <ListOfPages pages={useOwnPages(path, reply)} {...props} />;
}

type ListOfPagesProps<Item> = ListProps<Item> & { pages: ReturnType<typeof useOwnPages<Item>> };

export function ListOfPages<Item>({ pages, label, empty, above, children }: ListOfPagesProps<Item>) {
  const t = useTranslations();
  const { items, isLoaded, failure, reload, hasMore, showMore, moreFailure } = pages;
  const [isAdding, setIsAdding] = useState(false);
  const add = async () => {
    if (isAdding) return;
    setIsAdding(true);
    await showMore();
    setIsAdding(false);
  };
  if (!isLoaded) {
    if (!failure) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
    return (
      <StateMessage
        kind="error"
        {...failureWording(t, failure)}
        actions={
          <Button variant="outline" onPress={() => void reload()}>
            {t("action.tryAgain")}
          </Button>
        }
      />
    );
  }
  if (items.length === 0) return typeof empty === "string" ? <StateMessage kind="empty" title={empty} /> : empty;
  return (
    <>
      {above?.(items)}
      <ul aria-label={label} className={styles.list}>
        {items.map(children)}
      </ul>
      <FormProblem failure={moreFailure} waitSeconds={0} />
      {hasMore && (
        <div>
          <Button variant="outline" isBusy={isAdding} onPress={() => void add()}>
            {t("buying.more")}
          </Button>
        </div>
      )}
    </>
  );
}

type TotalsProps = { subtotalCents: number; discountCents: number; totalCents: number };

export function Totals({ subtotalCents, discountCents, totalCents }: TotalsProps) {
  const t = useTranslations("buying");
  const locale = useLocale();
  return (
    <dl className={styles.totals}>
      {discountCents > 0 && (
        <>
          <div>
            <dt>{t("subtotal")}</dt>
            <dd>{shownCents(locale, subtotalCents)}</dd>
          </div>
          <div>
            <dt>{t("discount")}</dt>
            <dd>−{shownCents(locale, discountCents)}</dd>
          </div>
        </>
      )}
      <div className={styles.sum}>
        <dt>{t("total")}</dt>
        <dd>{shownCents(locale, totalCents)}</dd>
      </div>
    </dl>
  );
}

/** The colour repeats what the words say. */
export function StateBadge({ look, children }: { look?: "good" | "wait" | undefined; children: ReactNode }) {
  return (
    <span className={styles.state} data-look={look}>
      {children}
    </span>
  );
}

type ConfirmProps = {
  /** The button that asks. */
  label: string;
  /** What it is about, for a screen reader, when a page has several of these. */
  named?: string;
  question: string;
  yes: string;
  no: string;
  isBusy: boolean;
  onYes: () => void;
};

/** Asks once more before something that cannot be undone. The question takes the place of the button. */
export function Confirm({ label, named, question, yes, no, isBusy, onYes }: ConfirmProps) {
  const [isAsking, setIsAsking] = useState(false);
  const [wasAsked, setWasAsked] = useState(false);
  if (!isAsking) {
    return (
      <Button
        variant="outline"
        autoFocus={wasAsked}
        {...(named && { "aria-label": `${label}: ${named}` })}
        onPress={() => {
          setIsAsking(true);
          setWasAsked(true);
        }}
      >
        {label}
      </Button>
    );
  }
  return (
    <div role="group" aria-label={question} className={styles.box}>
      <p>{question}</p>
      <div className={styles.row}>
        <Button autoFocus variant="primary" onPress={() => setIsAsking(false)}>
          {no}
        </Button>
        <Button variant="outline" isBusy={isBusy} onPress={onYes}>
          {yes}
        </Button>
      </div>
    </div>
  );
}

/** Says what an action did, and takes the focus, because the pressed button is often gone afterwards. */
export function Said({ children }: { children: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (children) line.current?.focus();
  }, [children]);
  return (
    <p ref={line} role="status" tabIndex={-1} className={styles.said}>
      {children}
    </p>
  );
}
