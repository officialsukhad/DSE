import type { ReactNode } from "react";
import styles from "./state-message.module.css";

type StateMessageProps = {
  /** An error is announced at once. Empty and unavailable states are not. */
  kind: "empty" | "unavailable" | "error";
  title: string;
  message?: string;
  /** The next step. Offer "Try again" only where the error allows it. */
  actions?: ReactNode;
};

/** Fills a panel or page that has nothing to show. */
export function StateMessage({ kind, title, message, actions }: StateMessageProps) {
  const isError = kind === "error";
  return (
    <div
      role={isError ? "alert" : undefined}
      className={isError ? `${styles.message} ${styles.error}` : styles.message}
    >
      <p className={styles.title}>{title}</p>
      {message && <p className={styles.text}>{message}</p>}
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}
