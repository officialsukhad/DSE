import katex from "katex";
import "katex/dist/katex.min.css";

/** Draws a formula into an empty element. False if it is not correct LaTeX. Only `formula.tsx` loads this file, when there is a formula. */
export function drawFormula(latex: string, place: HTMLElement): boolean {
  try {
    // Without trust, no command can add a link, a picture, HTML or a style. The limits stop a formula that never ends.
    katex.render(latex, place, { trust: false, strict: "ignore", throwOnError: true, maxSize: 20, maxExpand: 300 });
    return true;
  } catch {
    place.textContent = "";
    return false;
  }
}
