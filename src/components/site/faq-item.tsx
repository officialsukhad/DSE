import type { Faq } from "../../contracts/site-content";
import styles from "./site.module.css";
import { TextBlocks } from "./text-blocks";

/** A question that opens. A link to its place opens it too: see `usePlaceInList`. */
export function FaqItem({ faq: { id, question, answer }, hasPlace = false }: { faq: Faq; hasPlace?: boolean }) {
  return (
    <details id={hasPlace ? `faq-${id}` : undefined} className={styles.faq}>
      <summary>{question}</summary>
      <TextBlocks blocks={answer} level={4} />
    </details>
  );
}
