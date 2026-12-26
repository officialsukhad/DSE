import type { ReactNode } from "react";
import type { artworks } from "../../contracts/catalogue";
import styles from "./artwork.module.css";

export type ArtworkName = (typeof artworks)[number];

/** Drawn for this site, on a 120 by 120 square. */
const drawings: Readonly<Record<ArtworkName, { tint: "blush" | "sage" | "sand" | "peach"; lines: ReactNode }>> = {
  english: {
    tint: "blush",
    lines: (
      <>
        <path d="M18 34c14-6 29-5 42 4 13-9 28-10 42-4v54c-14-6-29-5-42 4-13-9-28-10-42-4z" />
        <path d="M60 38v54M70 50c8-4 15-5 23-3M70 62c8-4 15-5 23-3M70 74c8-4 15-5 23-3" />
        <path d="m28 74 8-24 8 24M31 66h10" />
      </>
    ),
  },
  chinese: {
    tint: "blush",
    lines: (
      <>
        <path d="m86 18 14 9-40 58-17 12 3-21zM80 28l14 9M46 76l14 9" />
        <path d="M20 102c12-7 21 5 33-1s18-4 26 0" />
      </>
    ),
  },
  mathematics: {
    tint: "sand",
    lines: (
      <>
        <path d="M18 84h86M44 102V16" />
        <path d="M24 26c8 66 34 66 48 0" />
        <path d="m80 38 12 14M92 38 80 52M97 36c0-5 7-5 7-1 0 3-7 5-7 8h8" />
      </>
    ),
  },
  biology: {
    tint: "sage",
    lines: (
      <>
        <path d="M42 14c0 26 36 26 36 46s-36 20-36 46M78 14c0 26-36 26-36 46s36 20 36 46" />
        <path d="M44 24h32M50 34h20M50 50h20M44 60h32M50 70h20M50 86h20M44 96h32" />
      </>
    ),
  },
  physics: {
    tint: "sage",
    lines: (
      <>
        <ellipse cx="60" cy="60" rx="44" ry="16" />
        <ellipse cx="60" cy="60" rx="44" ry="16" transform="rotate(60 60 60)" />
        <ellipse cx="60" cy="60" rx="44" ry="16" transform="rotate(120 60 60)" />
        <circle cx="60" cy="60" r="5" />
      </>
    ),
  },
  chemistry: {
    tint: "peach",
    lines: (
      <>
        <path d="M46 18h28M51 18v28L26 92c-3 6 0 11 7 11h54c7 0 10-5 7-11L69 46V18" />
        <path d="M38 72c8-5 14 5 22 0s14 5 22 0" />
        <circle cx="52" cy="86" r="4" />
        <circle cx="70" cy="91" r="3" />
      </>
    ),
  },
  economics: {
    tint: "sand",
    lines: (
      <>
        <path d="M22 18v80h80" />
        <path d="M36 98V74h12v24M58 98V60h12v38M80 98V44h12v54" />
        <path d="m32 56 22-18 14 8 28-24M84 21l12 1-1 12" />
      </>
    ),
  },
  geography: {
    tint: "sage",
    lines: (
      <>
        <circle cx="60" cy="60" r="42" />
        <path d="M18 60h84M25 38h70M25 82h70" />
        <path d="M60 18c-26 24-26 60 0 84M60 18c26 24 26 60 0 84" />
      </>
    ),
  },
  history: {
    tint: "sand",
    lines: (
      <>
        <path d="M18 42 60 18l42 24zM18 102h84M24 92h72" />
        <path d="M30 42v50M40 42v50M55 42v50M65 42v50M80 42v50M90 42v50" />
      </>
    ),
  },
  citizenship: {
    tint: "peach",
    lines: (
      <>
        <circle cx="60" cy="38" r="13" />
        <circle cx="30" cy="50" r="9" />
        <circle cx="90" cy="50" r="9" />
        <path d="M36 98c0-24 9-36 24-36s24 12 24 36zM16 88c0-14 5-20 14-20 4 0 7 1 9 4M104 88c0-14-5-20-14-20-4 0-7 1-9 4" />
      </>
    ),
  },
  general: {
    tint: "blush",
    lines: (
      <>
        <path d="m60 28 46 20-46 20-46-20z" />
        <path d="M34 58v22c14 12 38 12 52 0V58M106 48v28" />
        <circle cx="106" cy="81" r="4" />
      </>
    ),
  },
};

/** Decorative. The course's own words say what it is. */
export function Artwork({ name, className = "" }: { name: ArtworkName; className?: string }) {
  const { tint, lines } = drawings[name];
  return (
    <div aria-hidden="true" className={`${styles.artwork} ${styles[tint]} ${className}`}>
      <svg viewBox="0 0 120 120" className={styles.drawing}>
        <circle cx="60" cy="60" r="58" className={styles.disc} />
        <g className={styles.lines}>{lines}</g>
      </svg>
    </div>
  );
}
