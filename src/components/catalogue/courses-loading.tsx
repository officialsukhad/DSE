"use client";

import { useTranslations } from "next-intl";
import { Button } from "../controls/button";
import { Loading, Skeleton } from "../states/loading";
import styles from "./course-card.module.css";

/** As tall as the cards that replace it. */
export function CoursesLoading({ onRetry, count = 3 }: { onRetry: () => void; count?: number }) {
  const t = useTranslations();
  return (
    <Loading
      isLoading
      label={t("a11y.loadingContent")}
      placeholder={
        <div className={styles.grid}>
          {Array.from({ length: count }, (_, index) => (
            <Skeleton key={index} height="20rem" />
          ))}
        </div>
      }
      slow={
        <>
          {t("state.slow")}
          <Button variant="outline" onPress={onRetry}>
            {t("action.tryAgain")}
          </Button>
        </>
      }
    >
      {null}
    </Loading>
  );
}
