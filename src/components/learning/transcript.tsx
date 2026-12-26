"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "../controls/button";
import styles from "./learning.module.css";
import type { Transcript as Words } from "./player";
import { shownTime } from "./time";

type TranscriptProps = {
  transcripts: readonly Words[];
  /** The language that is shown first, if it is there. */
  first: Words["language"];
  time: number;
  onSeek?: (seconds: number) => void;
};

/** The words of the video. The line being spoken is marked, and pressing a line goes there. */
export function Transcript({ transcripts, first, time, onSeek }: TranscriptProps) {
  const t = useTranslations("video");
  const [chosen, setChosen] = useState(first);
  const list = useRef<HTMLOListElement>(null);
  const words = transcripts.find(({ language }) => language === chosen) ?? transcripts[0];
  const current = words ? words.cues.findLastIndex(({ from }) => from <= time) : -1;
  // Keeps the line in view inside its own box, without moving the page.
  useEffect(() => {
    const box = list.current;
    const line = box?.children[current] as HTMLElement | undefined;
    if (!box || !line || box.contains(document.activeElement)) return;
    if (line.offsetTop < box.scrollTop || line.offsetTop + line.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = line.offsetTop - box.clientHeight / 3;
    }
  }, [current]);
  if (!words) return null;
  return (
    <div className={styles.stack}>
      {transcripts.length > 1 && (
        <div role="group" aria-label={t("transcriptLanguage")} className={styles.row}>
          {transcripts.map(({ language }) => (
            <Button key={language} variant="outline" aria-pressed={language === words.language} onPress={() => setChosen(language)}>
              {t(`language.${language}`)}
            </Button>
          ))}
        </div>
      )}
      <ol ref={list} aria-label={t("transcript")} tabIndex={0} lang={words.language} className={styles.transcript}>
        {words.cues.map(({ from, text }, index) => (
          <li key={index} aria-current={index === current || undefined}>
            {onSeek ? (
              <button type="button" onClick={() => onSeek(from)}>
                <span className={styles.time}>{shownTime(from)}</span> {text}
              </button>
            ) : (
              <>
                <span className={styles.time}>{shownTime(from)}</span> {text}
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
