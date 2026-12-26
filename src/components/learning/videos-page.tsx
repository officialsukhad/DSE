"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileTrigger } from "react-aria-components";
import {
  createVideoRequestSchema,
  managedVideosResponseSchema,
  videoUploadResponseSchema,
  type ManagedVideo,
} from "../../contracts/materials";
import { linkedPagePath } from "../../contracts/routes";
import { shownMoment } from "../catalogue/format";
import { StateBadge } from "../commerce/parts";
import { useFormDraft } from "../commerce/use-form-draft";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { BothField } from "../publishing/fields";
import { shownIn } from "../publishing/form-values";
import styles from "../publishing/publishing.module.css";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { CourseItemsPage, useLearningOptions } from "./course-items";
import { shownTime } from "./time";
import { safeName, sendVideo, typeOf } from "./uploads";

const looks = { waiting: "wait", processing: "wait", ready: "good", failed: undefined } as const;
export const videoFiles = [".mp4", ".mov", ".webm"];
const largestVideo = 10 * 1024 * 1024 * 1024;
const videoTypes: readonly string[] = createVideoRequestSchema.shape.type.options;
export const wrongVideo = (file: File) => (!videoTypes.includes(typeOf(file)) ? "wrongType" : file.size === 0 ? "unreadable" : file.size > largestVideo ? "tooLarge" : null);
export const videoUploadKey = (viewerId: string | undefined, videoId: string) => `${viewerId} video ${videoId}`;

/** P13a. The videos of the tutor's courses. */
export function VideosPage() {
  const t = useTranslations();
  return (
    <CourseItemsPage
      title={t("videos.title")}
      intro={t("videos.intro")}
      permission="video.manage"
      path="/videos"
      reply={managedVideosResponseSchema}
      none={t("videos.none")}
      create={(courseId) => <NewVideo courseId={courseId} />}
    >
      {(video) => <VideoRow key={video.id} video={video} />}
    </CourseItemsPage>
  );
}

export function VideoState({ video: { state, durationSeconds, archived, updatedAt, captions } }: { video: ManagedVideo }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <div className={styles.row}>
      {archived && <StateBadge>{t("publishing.state.archived")}</StateBadge>}
      <StateBadge look={looks[state]}>{t(`videos.state.${state}`)}</StateBadge>
      <span className={styles.note}>
        {durationSeconds !== null && `${shownTime(durationSeconds)} · `}
        {t("videos.captionsCount", { count: captions.length })} · {t("publishing.updated", { date: shownMoment(locale, updatedAt) })}
      </span>
    </div>
  );
}

function VideoRow({ video }: { video: ManagedVideo }) {
  const locale = useLocale();
  return (
    <li className={styles.item}>
      <div className={styles.itemText}>
        <Link href={linkedPagePath(locale, "tutorVideo", { videoId: video.id })}>{shownIn(locale, video.title)}</Link>
        <VideoState video={video} />
      </div>
    </li>
  );
}

const nothing = { en: "", "zh-HK": "" };

function NewVideo({ courseId }: { courseId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const viewer = useWorkspaceViewer();
  const options = useLearningOptions();
  const { values, change, reset } = useFormDraft("new-video", { isOpen: false, title: nothing, file: null as File | null });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fileProblem, setFileProblem] = useState("");
  const { send, isPending, failure, waitSeconds } = useRequest();
  const { file, title, isOpen } = values;

  if (options && !options.canUploadVideos) return <p className={styles.box}>{t("videos.off")}</p>;
  if (!isOpen) {
    return (
      <Button variant="primary" isDisabled={!options} onPress={() => change({ isOpen: true })}>
        {t("videos.add")}
      </Button>
    );
  }
  const create = async () => {
    const wrong: Record<string, string> = {};
    for (const language of ["en", "zh-HK"] as const) {
      if (!title[language].trim()) wrong[`title.${language}`] = t("form.required");
      else if (title[language].trim().length > 200) wrong[`title.${language}`] = t("form.tooLong", { max: 200 });
    }
    setErrors(wrong);
    setFileProblem(file ? "" : t("videos.chooseFirst"));
    if (!file || Object.keys(wrong).length > 0) return;
    const body = { courseId, title, fileName: safeName(file.name), type: typeOf(file), bytes: file.size };
    const result = await send({ method: "POST", path: "/videos", body, reply: videoUploadResponseSchema, isKeyed: true });
    if (!result?.ok) return;
    const { video, upload } = result.data;
    // Its page asks for a new place if this one fails.
    sendVideo(videoUploadKey(viewer?.id, video.id), upload, file, () => {});
    reset();
    router.push(linkedPagePath(locale, "tutorVideo", { videoId: video.id }));
  };
  return (
    <section aria-label={t("videos.add")} className={styles.box}>
      <h2>{t("videos.add")}</h2>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <BothField name="title" label={t("courseEditor.field.title")} value={title} onChange={(next) => change({ title: next })} />
        <div className={styles.row}>
          <FileTrigger
            acceptedFileTypes={videoFiles}
            onSelect={(files) => {
              const chosen = files?.[0];
              if (!chosen) return;
              const wrong = wrongVideo(chosen);
              setFileProblem(wrong ? t(`files.refused.${wrong}`) : "");
              change({ file: wrong ? null : chosen });
            }}
          >
            <Button variant="outline">{t("videos.chooseFile")}</Button>
          </FileTrigger>
          <span className={styles.note}>{file ? file.name : t("videos.fileHelp")}</span>
        </div>
        <div role="alert">{fileProblem && <p className={`${styles.box} ${styles.wrong}`}>{fileProblem}</p>}</div>
        <div className={styles.row}>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("videos.upload")}
          </Button>
          <Button onPress={reset}>{t("action.cancel")}</Button>
        </div>
      </Form>
    </section>
  );
}
