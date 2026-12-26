"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, type ReactNode } from "react";
import { I18nProvider } from "react-aria-components";
import { Button } from "../controls/button";
import { Loading, Skeleton } from "../states/loading";
import { StateMessage } from "../states/state-message";
import type { Failure } from "./api-client";
import { failureWording } from "./failure-wording";
import styles from "./identity.module.css";

type IdentityFrameProps = {
  title: string;
  intro?: string;
  isLoading: boolean;
  /** Why the page cannot be shown at all. */
  failure?: Failure | null;
  onRetry: () => void;
  children: ReactNode;
};

/** The heading and one narrow column that every sign-in page shares. */
export function IdentityFrame({ title, intro, isLoading, failure, onRetry, children }: IdentityFrameProps) {
  const t = useTranslations();
  const heading = useRef<HTMLHeadingElement>(null);
  const shownTitle = useRef(title);

  // A new step replaces the button that was pressed, so keyboard and screen reader users start at its heading.
  useEffect(() => {
    if (shownTitle.current === title) return;
    shownTitle.current = title;
    heading.current?.focus();
  }, [title]);

  const retry = (
    <Button variant="outline" onPress={onRetry}>
      {t("action.tryAgain")}
    </Button>
  );
  return (
    <I18nProvider locale={useLocale()}>
      <div className={styles.page}>
        <div className={styles.heading}>
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {intro && !isLoading && !failure && <p>{intro}</p>}
        </div>
        <Loading
          isLoading={isLoading}
          label={t("a11y.loadingContent")}
          placeholder={<Skeleton height="16rem" />}
          slow={
            <>
              {t("state.slow")}
              {retry}
            </>
          }
        >
          {failure ? (
            <StateMessage kind="error" {...failureWording(t, failure)} actions={retry} />
          ) : (
            <div className={styles.stack}>{children}</div>
          )}
        </Loading>
      </div>
    </I18nProvider>
  );
}
