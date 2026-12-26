"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./identity.module.css";

type FocusStartProps = {
  /** `field` starts at the first field. `text` starts at the top, for something to read first. */
  at: "field" | "text";
  children: ReactNode;
};

/** For a part that replaces the button just pressed, so keyboard and screen reader users do not lose their place. */
export function FocusStart({ at, children }: FocusStartProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = at === "field" ? box.current?.querySelector<HTMLElement>("input, button") : box.current;
    target?.focus();
  }, [at]);
  return (
    <div ref={box} tabIndex={-1} className={`${styles.stack} ${styles.start}`}>
      {children}
    </div>
  );
}
