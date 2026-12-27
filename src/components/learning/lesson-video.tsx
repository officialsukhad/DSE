"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import type { z } from "zod";
import type { progressResponseSchema, StudentLesson } from "../../contracts/learning";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { Tabs } from "../controls/tabs";
import { atSignOut } from "../identity/drafts";
import { FormProblem } from "../identity/form-problem";
import { createStore, useStore } from "../identity/store";
import styles from "./learning.module.css";
import { LessonNotes } from "./lesson-notes";
import { Player, type PlayerControls } from "./player";
import { shownTime } from "./time";
import { Transcript } from "./transcript";
import { usePlayback } from "./use-playback";

const speeds = [0.75, 1, 1.25, 1.5, 1.75, 2];
/** The same for the next lesson, until the tab closes or someone signs out. */
const choices = createStore({ speed: 1, isLarge: false });
atSignOut(choices.reset);

type LessonVideoProps = {
  /** The student's notes at a moment, for a tab beside the video. */
  notes: Pick<ComponentProps<typeof LessonNotes>, "list" | "place">;
  path: `/${string}`;
  video: NonNullable<StudentLesson["video"]>;
  next: { href: string; title: string } | null;
  /** From a link to a moment, such as in a note. */
  startAt: number | null;
  /** What stands below the video, for the moment that is open. */
  ask: (seconds: number) => ReactNode;
  onProgress: (progress: z.infer<typeof progressResponseSchema>) => void;
};

/** The video of a lesson, with its chapters and words. Nothing is asked of the video company before the student presses play. */
export function LessonVideo({ path, video, next, startAt, notes, ask, onProgress }: LessonVideoProps) {
  const t = useTranslations("video");
  const locale = useLocale();
  const { title, durationSeconds, chapters, resumeAt } = video;
  const playback = usePlayback(path, onProgress);
  const { playing, start, isStarting, failure, waitSeconds, stoppedAt, isGone, isUnsaved } = playback;
  const { speed, isLarge } = useStore(choices);
  const controls = useRef<PlayerControls>(null);
  const isPlaying = useRef(false);
  const [time, setTime] = useState(0);
  const [canSetSpeed, setCanSetSpeed] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);

  const from = stoppedAt ?? startAt ?? resumeAt;
  const goTo = (seconds: number) => {
    setHasEnded(false);
    if (!playing) return void start(seconds);
    controls.current?.seek(Math.max(0, Math.min(seconds, durationSeconds)));
    controls.current?.play();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest("input, textarea, [role=listbox]")) return;
    if (!playing || event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key.toLowerCase()) {
      case "k":
        return isPlaying.current ? controls.current?.pause() : controls.current?.play();
      case "j":
        return goTo(time - 10);
      case "l":
        return goTo(time + 10);
      case "t":
        return choices.set({ speed, isLarge: !isLarge });
    }
  };
  const chapter = chapters.findLastIndex(({ atSeconds }) => atSeconds <= time);
  const names = { en: t("language.en"), "zh-HK": t("language.zh-HK") };
  const isConflict = failure?.code === "CONFLICT";
  return (
    <section aria-label={title} className={styles.watch} data-large={isLarge || undefined} onKeyDown={onKeyDown}>
      <div className={styles.stack}>
        {playing ? (
          <Player
            key={playing.playback.playbackId}
            player={playing.playback.player}
            title={title}
            startAt={playing.startAt}
            speed={speed}
            transcripts={playing.playback.transcripts}
            languageNames={names}
            controls={controls}
            onReady={({ speed: can }) => setCanSetSpeed(can)}
            onTime={(seconds) => {
              setTime(seconds);
              playback.onTime(seconds);
            }}
            onPlaying={(now) => {
              isPlaying.current = now;
              if (now) setHasEnded(false);
              playback.onPlaying(now);
            }}
            onEnded={() => setHasEnded(true)}
            onFailed={playback.onFailed}
          />
        ) : (
          <div className={styles.poster}>
            {isGone ? (
              <p role="alert">{t("gone")}</p>
            ) : (
              <>
                <p className={styles.posterTitle}>{title}</p>
                <p>{shownTime(durationSeconds)}</p>
                <div className={styles.row}>
                  <Button variant="primary" isBusy={isStarting} isDisabled={waitSeconds > 0} onPress={() => void start(stoppedAt ?? startAt)}>
                    {from > 0 ? t("playFrom", { time: shownTime(from) }) : t("play")}
                  </Button>
                  {from > 0 && (
                    <Button variant="outline" isDisabled={isStarting || waitSeconds > 0} onPress={() => void start(0)}>
                      {t("fromStart")}
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
        {isConflict ? (
          <p role="alert" className={`${commerce.box} ${commerce.warning}`}>
            {t("tooMany")}
          </p>
        ) : (
          !isGone && <FormProblem failure={failure} waitSeconds={waitSeconds} />
        )}
        <p role="status" className={isUnsaved ? commerce.note : styles.hidden}>
          {isUnsaved && t("unsaved")}
        </p>
        {hasEnded && (
          <div role="status" className={commerce.box}>
            <strong>{t("ended")}</strong>
            {next && (
              <p>
                <Link href={next.href}>{t("next", { title: next.title })}</Link>
              </p>
            )}
          </div>
        )}
        {playing && (
          <div className={styles.controls}>
            <Button variant="outline" onPress={() => goTo(time - 10)}>
              {t("back10")}
            </Button>
            <Button variant="outline" onPress={() => goTo(time + 10)}>
              {t("forward10")}
            </Button>
            <Button variant="outline" aria-pressed={isLarge} onPress={() => choices.set({ speed, isLarge: !isLarge })}>
              {t("large")}
            </Button>
            {canSetSpeed && (
              <Select
                label={t("speed")}
                placeholder={t("speed")}
                options={speeds.map((value) => ({ id: String(value), label: t("times", { speed: value }) }))}
                value={String(speed)}
                onChange={(key) => {
                  choices.set({ speed: Number(key), isLarge });
                  controls.current?.setSpeed(Number(key));
                }}
              />
            )}
          </div>
        )}
        {playing && <p className={commerce.note}>{t("keys")}</p>}
        <p className={commerce.note}>{t("watched", { percent: video.watchedPercent })}</p>
        {ask(Math.floor(playing ? time : from))}
      </div>
      <Tabs
        label={t("beside")}
        items={[
          ...(chapters.length > 0
            ? [
                {
                  id: "chapters",
                  label: t("chapters"),
                  content: (
                    <ol className={styles.chapters}>
                      {chapters.map(({ atSeconds, title: name }, index) => (
                        <li key={atSeconds} aria-current={(playing && index === chapter) || undefined}>
                          <button type="button" disabled={isStarting || isGone} onClick={() => goTo(atSeconds)}>
                            <span className={styles.time}>{shownTime(atSeconds)}</span> {name}
                          </button>
                        </li>
                      ))}
                    </ol>
                  ),
                },
              ]
            : []),
          {
            id: "transcript",
            label: t("transcript"),
            content: !playing ? (
              <p>{t(video.captions.length > 0 ? "transcriptLater" : "noTranscript")}</p>
            ) : playing.playback.transcripts.length === 0 ? (
              <p>{t("noTranscript")}</p>
            ) : (
              <Transcript transcripts={playing.playback.transcripts} first={locale} time={time} onSeek={goTo} />
            ),
          },
          { id: "notes", label: t("notes"), content: <LessonNotes {...notes} now={{ seconds: Math.floor(playing ? time : from), goTo }} /> },
        ]}
      />
    </section>
  );
}
