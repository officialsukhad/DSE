import styles from "./learning.module.css";

/** A bar that repeats what the words beside it say. */
export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  return <progress className={styles.progress} value={value} max={max || 1} aria-label={label} />;
}
