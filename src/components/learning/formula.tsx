"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./question.module.css";

/** KaTeX is large, so it is loaded by the first formula that someone sees. */
let loading: Promise<typeof import("./draw-formula")> | null = null;
const load = () =>
  (loading ??= import("./draw-formula").catch((problem: unknown) => {
    loading = null;
    throw problem;
  }));

/** One formula. Until it is drawn, and if it cannot be, its LaTeX shows as it was typed. */
export function Formula({ latex }: { latex: string }) {
  const place = useRef<HTMLSpanElement>(null);
  const [drawn, setDrawn] = useState<{ latex: string; isRight: boolean; isWide: boolean } | null>(null);
  useEffect(() => {
    let isOld = false;
    load().then(
      ({ drawFormula }) => {
        const element = place.current;
        if (isOld || !element) return;
        element.hidden = false;
        const isRight = drawFormula(latex, element);
        const isWide = isRight && element.scrollWidth > (element.parentElement?.clientWidth ?? Infinity);
        setDrawn({ latex, isRight, isWide });
      },
      // The LaTeX stays on the page.
      () => {},
    );
    return () => {
      isOld = true;
    };
  }, [latex]);
  const isShown = drawn?.latex === latex && drawn.isRight;
  return (
    <>
      {!isShown && <code className={drawn?.latex === latex ? styles.badFormula : undefined}>{latex}</code>}
      <span ref={place} hidden={!isShown} className={drawn?.isWide ? styles.wideFormula : undefined} {...(drawn?.isWide && { tabIndex: 0 })} />
    </>
  );
}
