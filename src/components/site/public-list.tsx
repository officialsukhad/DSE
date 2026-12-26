"use client";

import { useTranslations } from "next-intl";
import { useEffect, type ReactNode } from "react";
import { Button } from "../controls/button";
import { failureWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { Loading, Skeleton } from "../states/loading";
import { StateMessage } from "../states/state-message";
import type { usePublicList } from "../catalogue/public-read";
import styles from "./site.module.css";

type PublicListPageProps<Item> = {
  title: string;
  intro: string;
  emptyTitle: string;
  list: ReturnType<typeof usePublicList<Item>>;
  children: (items: readonly Item[]) => ReactNode;
  /** Shown under the list, whatever became of the list. */
  after?: ReactNode;
};

/** A page that is one list, with its heading, its states and the way to see more. */
export function PublicListPage<Item>({ title, intro, emptyTitle, list, children, after }: PublicListPageProps<Item>) {
  const t = useTranslations();
  const { items, failure, isLoading, retry, hasMore, isAdding, showMore, moreFailure } = list;
  usePlaceInList(items !== null);
  const again = (
    <Button variant="outline" onPress={retry}>
      {t("action.tryAgain")}
    </Button>
  );
  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h1>{title}</h1>
        <p>{intro}</p>
      </div>
      <Loading
        isLoading={isLoading}
        label={t("a11y.loadingContent")}
        placeholder={<Skeleton height="20rem" />}
        slow={
          <>
            {t("state.slow")}
            {again}
          </>
        }
      >
        {failure ? (
          <StateMessage kind="error" {...failureWording(t, failure)} actions={again} />
        ) : items?.length ? (
          children(items)
        ) : (
          <StateMessage kind="empty" title={emptyTitle} />
        )}
      </Loading>
      <FormProblem failure={moreFailure} waitSeconds={0} />
      {hasMore && (
        <div>
          <Button variant="outline" isBusy={isAdding} onPress={() => void showMore()}>
            {t("site.showMore")}
          </Button>
        </div>
      )}
      {after}
    </div>
  );
}

/** The browser looks for `#place` before the list has arrived, so it is found again afterwards. */
function usePlaceInList(isLoaded: boolean) {
  useEffect(() => {
    if (!isLoaded) return;
    const find = () => {
      const place = location.hash && document.getElementById(decodePlace(location.hash.slice(1)));
      if (!place) return;
      if (place instanceof HTMLDetailsElement) place.open = true;
      place.scrollIntoView();
      (place.querySelector<HTMLElement>("summary") ?? place).focus({ preventScroll: true });
    };
    find();
    window.addEventListener("hashchange", find);
    return () => window.removeEventListener("hashchange", find);
  }, [isLoaded]);
}

function decodePlace(place: string) {
  try {
    return decodeURIComponent(place);
  } catch {
    return place;
  }
}
