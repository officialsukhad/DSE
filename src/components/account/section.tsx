"use client";

import { useId, type ReactNode, type Ref } from "react";
import styles from "../identity/identity.module.css";

type SectionProps = { title: string; intro?: string; ref?: Ref<HTMLElement>; children: ReactNode };

/** One titled part of an account page. */
export function Section({ title, intro, ref, children }: SectionProps) {
  const titleId = useId();
  return (
    <section ref={ref} aria-labelledby={titleId} className={styles.section}>
      <h2 id={titleId} tabIndex={-1}>
        {title}
      </h2>
      {intro && <p className={styles.note}>{intro}</p>}
      {children}
    </section>
  );
}
