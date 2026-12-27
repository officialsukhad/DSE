"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { QuestionBlock } from "../../contracts/assessment";
import { Formula } from "./formula";
import { piecesOf } from "./pieces";
import styles from "./question.module.css";

/** Words with formulas in them. Nothing in them is ever read as HTML. */
export function Words({ children }: { children: string }) {
  return piecesOf(children).map(({ kind, text }, index) => (kind === "formula" ? <Formula key={index} latex={text} /> : <span key={index}>{text}</span>));
}

type QuestionTextProps = {
  blocks: readonly QuestionBlock[];
  /** The language of the words, which can differ from the page's. */
  lang?: string;
};

/** A text of a question, with its formulas and pictures. It also fits inside a label. */
export function QuestionText({ blocks, lang }: QuestionTextProps) {
  if (blocks.length === 0) return null;
  return (
    <span lang={lang} className={styles.text}>
      {blocks.map((block, index) =>
        block.kind === "text" ? (
          <span key={index} className={styles.words}>
            <Words>{block.text}</Words>
          </span>
        ) : (
          <Picture key={index} fileId={block.fileId} alt={block.alt} />
        ),
      )}
    </span>
  );
}

export function Picture({ fileId, alt }: { fileId: string; alt: string }) {
  const t = useTranslations("paper");
  const [hasFailed, setHasFailed] = useState(false);
  if (hasFailed) return <span className={styles.lostPicture}>{t("pictureFailed", { words: alt })}</span>;
  // The address checks who is asking each time, so no copy of the picture may be made by an image service.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/api/v1/files/${encodeURIComponent(fileId)}/content`} alt={alt} className={styles.picture} onError={() => setHasFailed(true)} />;
}
