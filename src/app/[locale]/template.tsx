import type { ReactNode } from "react";
import styles from "./template.module.css";

/** A new copy mounts on every navigation, which plays the short fade. A newer navigation replaces it. */
export default function Template({ children }: { children: ReactNode }) {
  return <div className={styles.page}>{children}</div>;
}
