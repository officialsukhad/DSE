"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./magnetic.module.css";

/** How far the surface follows the pointer. The words go a little further. */
const reach = 6;

/**
 * U03. The inside of one link that invites to look around. Its surface leans to the pointer, and the area that can be pressed stays where it is.
 * It is still on touch screens and with reduced motion. Never use it to pay, submit or delete.
 */
export function Magnetic({ children }: { children: ReactNode }) {
  const surface = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = surface.current;
    const area = element?.closest("a, button");
    if (!element || !(area instanceof HTMLElement)) return;
    const moves = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    const pull = (x: number, y: number) => {
      element.style.setProperty("--pull-x", `${x}px`);
      element.style.setProperty("--pull-y", `${y}px`);
    };
    const follow = (event: PointerEvent) => {
      if (!moves.matches) return pull(0, 0);
      const { left, top, width, height } = area.getBoundingClientRect();
      const share = (at: number, start: number, size: number) => Math.max(-1, Math.min(1, ((at - start) / size) * 2 - 1));
      pull(share(event.clientX, left, width) * reach, share(event.clientY, top, height) * reach);
    };
    const rest = () => pull(0, 0);
    area.addEventListener("pointermove", follow);
    area.addEventListener("pointerleave", rest);
    return () => {
      area.removeEventListener("pointermove", follow);
      area.removeEventListener("pointerleave", rest);
    };
  }, []);
  return (
    <span ref={surface} className={styles.surface}>
      <span className={styles.words}>{children}</span>
    </span>
  );
}
