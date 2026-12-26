"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { Failure } from "./api-client";
import { failureWording } from "./failure-wording";
import styles from "./identity.module.css";

type FormProblemProps = {
  /** Null when nothing is wrong, or when the fields already explain it. */
  failure: Failure | null;
  waitSeconds: number;
  action?: ReactNode;
};

/** One message above a form. The wait counts down outside the alert, so it is not read out every second. */
export function FormProblem({ failure, waitSeconds, action }: FormProblemProps) {
  const t = useTranslations();
  const isWaiting = failure?.code === "RATE_LIMITED" && failure.retryAfterSeconds !== null;
  const wording = failure && !(isWaiting && waitSeconds === 0) ? failureWording(t, failure) : null;
  return (
    <div className={styles.problem}>
      <div role="alert">
        {wording && (
          <>
            <strong>{wording.title}</strong>
            {wording.message && <p>{wording.message}</p>}
          </>
        )}
      </div>
      {wording && isWaiting && <p>{t("error.rateLimited.message", { seconds: waitSeconds })}</p>}
      {wording && action}
    </div>
  );
}
