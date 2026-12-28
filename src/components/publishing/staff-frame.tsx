"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import { I18nProvider } from "react-aria-components";
import type { Permission } from "../../contracts/permissions";
import { Button } from "../controls/button";
import type { Failure } from "../identity/api-client";
import { failureWording } from "../identity/failure-wording";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { showInOrder } from "../states/in-order";
import { Loading, Skeleton } from "../states/loading";
import { StateMessage } from "../states/state-message";
import styles from "./publishing.module.css";

/** Shows a staff page only to someone who may use it. The server checks every request again. */
export function NeedsPermission({ anyOf, children }: { anyOf: readonly Permission[]; children: ReactNode }) {
  const t = useTranslations();
  const viewer = useWorkspaceViewer();
  if (!viewer) return null;
  if (!anyOf.some((permission) => viewer.permissions.includes(permission))) {
    return (
      <StateMessage
        kind="unavailable"
        isPage
        title={t("error.actionForbidden.title")}
        message={t("error.actionForbidden.message")}
      />
    );
  }
  return children;
}

type StaffFrameProps = {
  title: string;
  intro?: ReactNode;
  backHref?: string;
  isLoading?: boolean;
  failure?: Failure | null;
  onRetry?: () => void;
  children?: ReactNode;
};

export function StaffFrame({
  title,
  intro,
  backHref,
  isLoading = false,
  failure = null,
  onRetry,
  children,
}: StaffFrameProps) {
  const t = useTranslations();
  const retry = onRetry && (
    <Button variant="outline" onPress={onRetry}>
      {t("action.tryAgain")}
    </Button>
  );
  return (
    <I18nProvider locale={useLocale()}>
      <div className={styles.page}>
        <div className={styles.heading}>
          {backHref && (
            <p>
              <Link href={backHref}>{t("publishing.backToList")}</Link>
            </p>
          )}
          <h1 tabIndex={-1}>{title}</h1>
          {intro && !isLoading && !failure && (typeof intro === "string" ? <p>{intro}</p> : intro)}
        </div>
        <Loading
          isLoading={isLoading}
          label={t("a11y.loadingContent")}
          placeholder={<Skeleton height="20rem" />}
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
