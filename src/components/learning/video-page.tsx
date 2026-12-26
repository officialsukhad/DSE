"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { FileTrigger } from "react-aria-components";
import {
  captionsRequestSchema,
  contentLanguages,
  managedVideoSchema,
  saveVideoRequestSchema,
  videoPreviewSchema,
  videoUploadResponseSchema,
  type ManagedVideo,
  type VideoPreview,
} from "../../contracts/materials";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { Confirm, Said } from "../commerce/parts";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { DraftForm } from "../publishing/draft-form";
import { BothField } from "../publishing/fields";
import { shownIn, type Both } from "../publishing/form-values";
import type { Problem } from "../publishing/problems";
import styles from "../publishing/publishing.module.css";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { useDraft } from "../publishing/use-draft";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { useLearningOptions } from "./course-items";
import { UploadProgress } from "./file-upload";
import learning from "./learning.module.css";
import { Player, type PlayerControls } from "./player";
import { secondsOf, shownTime } from "./time";
import { Transcript } from "./transcript";
import { forgetUpload, sendVideo, uploads } from "./uploads";
import { videoFiles, VideoState, videoUploadKey, wrongVideo } from "./videos-page";
import Link from "next/link";

const videoPath = (id: string): `/${string}` => `/videos/${encodeURIComponent(id)}`;
/** The server asks the video company at most this often. */
const askEverySeconds = 30;

/** P13a. One video: its file, names, chapters and captions. */
export function VideoPage({ videoId }: { videoId: string }) {
  return (
    <NeedsPermission anyOf={["video.manage"]}>
      <VideoLoader key={videoId} videoId={videoId} />
    </NeedsPermission>
  );
}

function VideoLoader({ videoId }: { videoId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data: video, failure, reload, set } = useOwn(videoPath(videoId), managedVideoSchema);
  return (
    <StaffFrame
      title={video ? shownIn(locale, video.title) : t("videos.title")}
      intro={video && <VideoState video={video} />}
      backHref={destinationPath(locale, "tutor", "videoLibrary")}
      isLoading={!video && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {video && <VideoEditor video={video} onChanged={set} reload={() => void reload()} />}
    </StaffFrame>
  );
}

type EditorProps = { video: ManagedVideo; onChanged: (video: ManagedVideo) => void; reload: () => void };
type VideoForm = { title: Both; chapters: { at: string; title: Both }[] };
const nothing = { en: "", "zh-HK": "" };

function VideoEditor({ video, onChanged, reload }: EditorProps) {
  const t = useTranslations();
  const { id, version, title, chapters, archived } = video;
  const savedForm = useMemo<VideoForm>(() => ({ title, chapters: chapters.map(({ atSeconds, title: name }) => ({ at: shownTime(atSeconds), title: name })) }), [title, chapters]);
  const work = useDraft<VideoForm>(`video ${id}`, version, savedForm);
  const { form, change } = work;
  // Our own change of the captions is no change by someone else.
  const changedHere = (next: ManagedVideo) => {
    if (!work.isOutdated) work.saved(savedForm, next.version);
    onChanged(next);
  };
  return (
    <>
      <VideoFile video={video} reload={reload} />
      {video.state === "ready" && <Preview videoId={id} title={title} />}
      {archived ? (
        <p>{t("publishing.cannotEdit")}</p>
      ) : (
        <>
          <section className={styles.section}>
            <h2>{t("videos.details")}</h2>
            <p className={styles.note}>{t("videos.kept")}</p>
            <DraftForm
              work={work}
              request={(content) => ({ method: "PUT", path: videoPath(id), body: { version, ...(content as object) } })}
              reply={managedVideoSchema}
              check={(typed) => checkVideo(t, typed, video.durationSeconds)}
              refused={(fields) => fields.map(({ path }) => ({ name: path, label: t("videos.chapters"), message: t("form.invalidFormat") }))}
              onSaved={onChanged}
              onOutdated={reload}
            >
              <BothField name="title" label={t("courseEditor.field.title")} value={form.title} onChange={(next) => change({ title: next })} />
              <Chapters chapters={form.chapters} onChange={(next) => change({ chapters: next })} />
            </DraftForm>
          </section>
          <Captions video={video} onChanged={changedHere} />
        </>
      )}
      <Archive video={video} isUnsaved={work.isChanged} onChanged={onChanged} reload={reload} />
    </>
  );
}

type Translate = ReturnType<typeof useTranslations<never>>;

function checkVideo(t: Translate, { title, chapters }: VideoForm, duration: number | null): { content: unknown } | { problems: Problem[] } {
  const problems: Problem[] = [];
  const need = (text: Both, name: string, label: string) => {
    for (const language of contentLanguages) {
      const field = { name: `${name}.${language}`, label: t("publishing.inLanguage", { field: label, language: t(`publishing.language.${language}`) }) };
      if (!text[language].trim()) problems.push({ ...field, message: t("form.required") });
      else if (text[language].trim().length > 200) problems.push({ ...field, message: t("form.tooLong", { max: 200 }) });
    }
  };
  need(title, "title", t("courseEditor.field.title"));
  const times = chapters.map(({ at }) => secondsOf(at));
  chapters.forEach((chapter, index) => {
    const label = t("videos.chapter", { number: index + 1 });
    const seconds = times[index] ?? null;
    const at = { name: `chapters.${index}.at`, label: `${label}, ${t("videos.chapterTime")}` };
    if (seconds === null) problems.push({ ...at, message: t("videos.badTime") });
    else if (duration !== null && seconds >= duration) problems.push({ ...at, message: t("videos.afterEnd", { time: shownTime(duration) }) });
    else if (times.indexOf(seconds) !== index) problems.push({ ...at, message: t("videos.sameTime") });
    need(chapter.title, `chapters.${index}.title`, label);
  });
  if (problems.length > 0) return { problems };
  const content = {
    title,
    chapters: chapters
      .map((chapter, index) => ({ atSeconds: times[index]!, title: chapter.title }))
      .sort((a, b) => a.atSeconds - b.atSeconds),
  };
  const parsed = saveVideoRequestSchema.safeParse({ version: 1, ...content });
  return parsed.success ? { content } : { problems: [{ name: "title.en", label: t("courseEditor.field.title"), message: t("form.invalidFormat") }] };
}

function Chapters({ chapters, onChange }: { chapters: VideoForm["chapters"]; onChange: (chapters: VideoForm["chapters"]) => void }) {
  const t = useTranslations();
  return (
    <fieldset className={learning.group}>
      <legend>{t("videos.chapters")}</legend>
      <p className={styles.note}>{t("videos.chaptersHelp")}</p>
      {chapters.map((chapter, index) => {
        const set = (part: Partial<typeof chapter>) => onChange(chapters.map((old, place) => (place === index ? { ...old, ...part } : old)));
        const name = t("videos.chapter", { number: index + 1 });
        return (
          <div key={index} role="group" aria-label={name} className={styles.box}>
            <div className={styles.row}>
              <TextField
                name={`chapters.${index}.at`}
                label={t("videos.chapterTime")}
                help={t("videos.timeHelp")}
                autoComplete="off"
                value={chapter.at}
                onChange={(at) => set({ at })}
              />
              <Button variant="outline" aria-label={t("publishing.removeNamed", { name })} onPress={() => onChange(chapters.filter((_, place) => place !== index))}>
                <span aria-hidden="true">×</span>
              </Button>
            </div>
            <BothField name={`chapters.${index}.title`} label={name} value={chapter.title} onChange={(title) => set({ title })} />
          </div>
        );
      })}
      <div>
        <Button variant="outline" isDisabled={chapters.length >= 100} onPress={() => onChange([...chapters, { at: chapters.length === 0 ? "0:00" : "", title: nothing }])}>
          {t("videos.addChapter")}
        </Button>
      </div>
    </fieldset>
  );
}

function VideoFile({ video: { id, state, archived }, reload }: { video: ManagedVideo; reload: () => void }) {
  const t = useTranslations();
  const viewer = useWorkspaceViewer();
  const options = useLearningOptions();
  const key = videoUploadKey(viewer?.id, id);
  const sending = useStore(uploads)[key];
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [wrong, setWrong] = useState("");
  const isSent = sending?.step === "sent";
  const isPreparing = state === "processing" || (state === "waiting" && isSent);

  // Asks once at the end of the upload, and then as often as the server asks the company.
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  useEffect(() => {
    if (isSent) latest.current();
  }, [isSent]);
  useEffect(() => {
    if (!isPreparing) return;
    const timer = setInterval(() => latest.current(), askEverySeconds * 1000);
    return () => clearInterval(timer);
  }, [isPreparing]);

  if (state === "ready") return null;
  const start = async (file: File) => {
    const found = wrongVideo(file);
    setWrong(found ? t(`files.refused.${found}`) : "");
    if (found) return;
    forgetUpload(key);
    const result = await send({ method: "POST", path: `${videoPath(id)}/upload`, reply: videoUploadResponseSchema, isKeyed: true });
    if (result?.ok) sendVideo(key, result.data.upload, file, () => void start(file));
    else if (result?.failure.code === "CONFLICT") reload();
  };
  const isMoving = sending?.step === "starting" || sending?.step === "sending";
  return (
    <section className={styles.section}>
      <h2>{t("videos.file")}</h2>
      {isPreparing ? (
        <>
          <p role="status">{t("videos.preparing")}</p>
          <div>
            <Button variant="outline" onPress={reload}>
              {t("files.look")}
            </Button>
          </div>
        </>
      ) : (
        <>
          {!isMoving && <p>{t(state === "failed" ? "videos.failed" : "videos.noFile")}</p>}
          <UploadProgress uploadKey={key} state={sending?.step === "failed" ? undefined : sending} />
          {sending?.step === "failed" && <p role="alert">{t("files.notSent", { name: sending.name })}</p>}
          <FormProblem failure={failure} waitSeconds={waitSeconds} />
          <div role="alert">{wrong && <p className={`${styles.box} ${styles.wrong}`}>{wrong}</p>}</div>
          {options && !options.canUploadVideos && <p className={styles.box}>{t("videos.off")}</p>}
          {!isMoving && options?.canUploadVideos && !archived && (
            <div className={styles.row}>
              <FileTrigger acceptedFileTypes={videoFiles} onSelect={(files) => files?.[0] && void start(files[0])}>
                <Button variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0}>
                  {t("videos.chooseFile")}
                </Button>
              </FileTrigger>
              <span className={styles.note}>{t("videos.fileHelp")}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Plays the video for its tutor, and for whoever is approving the course. */
export function Preview({ videoId, title }: { videoId: string; title: Both }) {
  const t = useTranslations();
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [playing, setPlaying] = useState<VideoPreview | null>(null);
  const [time, setTime] = useState(0);
  const controls = useRef<PlayerControls>(null);
  const names = { en: t("video.language.en"), "zh-HK": t("video.language.zh-HK") };
  const watch = async () => {
    const result = await send({ method: "POST", path: `${videoPath(videoId)}/preview`, reply: videoPreviewSchema, isKeyed: true });
    if (result?.ok) setPlaying(result.data);
  };
  return (
    <section className={styles.section}>
      <h2>{t("videos.watch")}</h2>
      {playing ? (
        <>
          <Player
            key={playing.player.kind === "bunny" ? playing.player.embedUrl : playing.player.src}
            player={playing.player}
            title={shownIn(locale, title)}
            startAt={time}
            speed={1}
            transcripts={playing.transcripts}
            languageNames={names}
            controls={controls}
            onTime={setTime}
            onFailed={() => setPlaying(null)}
          />
          {playing.transcripts.length > 0 ? (
            <Transcript
              transcripts={playing.transcripts}
              first={locale}
              time={time}
              onSeek={(seconds) => {
                controls.current?.seek(seconds);
                controls.current?.play();
              }}
            />
          ) : (
            <p className={styles.note}>{t("video.noTranscript")}</p>
          )}
        </>
      ) : (
        <>
          <FormProblem failure={failure} waitSeconds={waitSeconds} />
          <div>
            <Button variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void watch()}>
              {t(time > 0 ? "video.goOn" : "video.play")}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

type Language = (typeof contentLanguages)[number];

function Captions({ video: { id, captions }, onChanged }: { video: ManagedVideo; onChanged: (video: ManagedVideo) => void }) {
  const t = useTranslations();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [problem, setProblem] = useState("");
  const [said, setSaid] = useState("");
  const path = (language: Language) => `${videoPath(id)}/captions/${language}` as const;
  const add = async (language: Language, file: File) => {
    setSaid("");
    const vtt = (await file.text()).replace(/^\uFEFF/, "");
    if (!vtt.startsWith("WEBVTT") || !captionsRequestSchema.safeParse({ vtt }).success) return setProblem(t("videos.badCaptions"));
    setProblem("");
    const result = await send({ method: "PUT", path: path(language), body: { vtt }, reply: managedVideoSchema });
    if (result?.ok) {
      onChanged(result.data);
      setSaid(t("videos.captionsSaved"));
    } else if (result?.failure.code === "VALIDATION_FAILED") setProblem(t("videos.badCaptions"));
  };
  const remove = async (language: Language) => {
    setSaid("");
    setProblem("");
    const result = await send({ method: "DELETE", path: path(language), reply: managedVideoSchema });
    if (!result?.ok) return;
    onChanged(result.data);
    setSaid(t("videos.captionsRemoved"));
  };
  return (
    <section className={styles.section}>
      <h2>{t("videos.captions")}</h2>
      <p>{t("videos.captionsHelp")}</p>
      <FormProblem failure={problem ? null : failure} waitSeconds={waitSeconds} />
      <div role="alert">{problem && <p className={`${styles.box} ${styles.wrong}`}>{problem}</p>}</div>
      <ul className={styles.list}>
        {contentLanguages.map((language) => {
          const name = t(`video.language.${language}`);
          const has = captions.includes(language);
          return (
            <li key={language} className={styles.item}>
              <div className={styles.itemText}>
                <strong>{name}</strong>
                <span className={styles.note}>{t(has ? "videos.hasCaptions" : "videos.noCaptions")}</span>
              </div>
              <FileTrigger acceptedFileTypes={[".vtt"]} onSelect={(files) => files?.[0] && void add(language, files[0])}>
                <Button variant="outline" isBusy={isPending} aria-label={`${t(has ? "videos.replaceCaptions" : "videos.addCaptions")}: ${name}`}>
                  {t(has ? "videos.replaceCaptions" : "videos.addCaptions")}
                </Button>
              </FileTrigger>
              {has && (
                <Confirm
                  label={t("videos.removeCaptions")}
                  question={t("videos.removeCaptionsAsk", { language: name })}
                  yes={t("videos.removeCaptions")}
                  no={t("action.cancel")}
                  isBusy={isPending}
                  onYes={() => void remove(language)}
                />
              )}
            </li>
          );
        })}
      </ul>
      <Said>{said}</Said>
    </section>
  );
}

function Archive({ video, isUnsaved, onChanged, reload }: { video: ManagedVideo; isUnsaved: boolean; onChanged: (video: ManagedVideo) => void; reload: () => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [said, setSaid] = useState("");
  const action = video.archived ? "unarchive" : "archive";
  const act = async () => {
    setSaid("");
    const body = { action, version: video.version };
    const result = await send({ method: "POST", path: `${videoPath(video.id)}/actions`, body, reply: managedVideoSchema, isKeyed: true });
    if (result?.ok) {
      onChanged(result.data);
      setSaid(t(`publishing.done.${action}`));
    } else if (result?.failure.code === "CONFLICT") reload();
  };
  return (
    <section className={styles.section}>
      <h2>{t("videos.use")}</h2>
      <p>{t("videos.useHelp")}</p>
      {failure?.code === "ACTION_FORBIDDEN" ? (
        <p role="alert" className={`${styles.box} ${styles.warning}`}>
          {t("items.inUse")}
        </p>
      ) : (
        <FormProblem failure={failure} waitSeconds={waitSeconds} />
      )}
      <Said>{said}</Said>
      <div className={styles.row}>
        <Link href={linkedPagePath(locale, "courseEditor", { courseId: video.courseId })}>{t("items.toCourse")}</Link>
        <Button isBusy={isPending} isDisabled={isUnsaved || waitSeconds > 0} onPress={() => void act()}>
          {t(`publishing.action.${action}`)}
        </Button>
      </div>
    </section>
  );
}
