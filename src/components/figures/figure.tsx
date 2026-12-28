import type { ReactNode } from "react";
import type { Share } from "../../contracts/performance";
import styles from "./figures.module.css";

type FigureProps = {
  label: string;
  /** Null when there is too little to say anything. That is never written as zero. */
  value: string | null;
  notEnough: string;
  /** What it was worked out from, and when. */
  source: ReactNode;
};

/** One figure with its name and where it comes from. Put several in a `Figures`. */
export function Figure({ label, value, notEnough, source }: FigureProps) {
  return (
    <div className={styles.figure}>
      <dt>{label}</dt>
      <dd className={value === null ? styles.notEnough : styles.value}>{value ?? notEnough}</dd>
      <dd className={styles.source}>{source}</dd>
    </div>
  );
}

export const Figures = ({ children }: { children: ReactNode }) => <dl className={styles.figures}>{children}</dl>;

/** The percentage of a share, or null when it is too small a number to show. */
export const percentOf = (share: Share) => (share.state === "ready" ? share.percent : null);
