"use client";

import { useEffect, useState, type ReactNode } from "react";
import styles from "./loading.module.css";

const slowAfterMilliseconds = 10_000;

type SkeletonProps = { width?: string; height: string };

/** One placeholder block. Give it the size of the content it stands for, so nothing moves later. */
export function Skeleton({ width = "100%", height }: SkeletonProps) {
  return <span className={styles.block} style={{ width, height }} />;
}

type LoadingProps = {
  isLoading: boolean;
  /** Read out once when loading starts. */
  label: string;
  placeholder: ReactNode;
  /** Shown under the placeholder after ten seconds. Offer a way to try again. */
  slow?: ReactNode;
  /** The content, or an empty or error state. Always pass one of them once loading ends. */
  children: ReactNode;
};

/** U05. Shows a placeholder, then uncovers what replaces it. */
export function Loading({ isLoading, label, placeholder, slow, children }: LoadingProps) {
  // Content that was there from the start appears at once.
  const [hasLoaded, setHasLoaded] = useState(isLoading);
  if (isLoading && !hasLoaded) setHasLoaded(true);

  return (
    <div aria-busy={isLoading}>
      <span role="status" className={styles.announcement}>
        {isLoading ? label : ""}
      </span>
      {isLoading ? (
        <div className={styles.placeholder}>
          <div aria-hidden="true">{placeholder}</div>
          {slow !== undefined && <Slow>{slow}</Slow>}
        </div>
      ) : (
        <div className={hasLoaded ? styles.revealed : undefined}>{children}</div>
      )}
    </div>
  );
}

function Slow({ children }: { children: ReactNode }) {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), slowAfterMilliseconds);
    return () => clearTimeout(timer);
  }, []);
  return <div role="status">{isSlow && <div className={styles.slow}>{children}</div>}</div>;
}
