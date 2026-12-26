import type { BrowserContext } from "@playwright/test";
import { localeQuerySchema } from "../../src/contracts/catalogue";
import {
  lessonDoneRequestSchema,
  playbackSchema,
  progressRequestSchema,
  progressResponseSchema,
  startPlaybackRequestSchema,
  studentCourseSchema,
  studentHomeSchema,
  studentLessonSchema,
  type StudentCourse,
  type StudentHome,
  type StudentLesson,
} from "../../src/contracts/learning";
import type { Locale } from "../../src/i18n/locales";
import * as examples from "../../tests/support/learning-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { MaterialsServer } from "./materials-server";
import { ok, read } from "./site-server";

type Playback = { id: string; sequence: number; position: number; watched: (readonly [number, number])[] };

/** One student with one course: its lessons, the video in the first, and where the student is. */
export class LessonsServer extends MaterialsServer {
  /** The access to the course ends when a test sets this to false. */
  hasAccess = true;
  home: StudentHome = examples.exampleHome;
  /** What a test changes about the course and its lessons. */
  outlineChange: Partial<StudentCourse> = {};
  lessonChange: Partial<StudentLesson> = {};
  readonly playbacks: Playback[] = [];
  /** How long the address of a player works. */
  addressSeconds = 3600;
  private lessonState: StudentLesson["state"] = "started";

  constructor(identity: IdentityServer) {
    super(identity);
    this.addLessons();
  }

  /** The student, while they have the course. */
  protected learner(context: BrowserContext, needsAccess = true) {
    const viewer = this.identity.readyViewer(context);
    if (!viewer) throw new Refusal("UNAUTHENTICATED");
    if (!viewer.workspaces.includes("student")) throw new Refusal("FORBIDDEN");
    if (needsAccess && !this.hasAccess) throw new Refusal("NOT_FOUND");
    return viewer;
  }

  private watchedSeconds() {
    const seconds = new Set(this.playbacks.flatMap(({ watched }) => watched.flatMap(([from, to]) => Array.from({ length: to - from }, (_, index) => from + index))));
    return seconds.size;
  }

  protected lessonFor(id: string, locale: Locale): StudentLesson {
    const course = examples.exampleStudentCourse(locale);
    const all = course.modules.flatMap((module) => module.lessons.map((lesson) => ({ ...lesson, moduleTitle: module.title })));
    const index = all.findIndex((lesson) => lesson.id === id);
    const lesson = all[index];
    if (!lesson) throw new Refusal("NOT_FOUND");
    const name = (place: number) => (all[place] ? { id: all[place].id, title: all[place].title } : null);
    const example = examples.exampleLesson(locale);
    const isFirst = index === 0;
    const durationSeconds = 12;
    return {
      ...example,
      id,
      title: lesson.title,
      moduleTitle: lesson.moduleTitle,
      state: isFirst ? this.lessonState : "notStarted",
      video: isFirst
        ? {
            ...example.video!,
            durationSeconds,
            chapters: [
              { atSeconds: 0, title: locale === "en" ? "Start" : "開始" },
              { atSeconds: 6, title: locale === "en" ? "Second half" : "後半部分" },
            ],
            resumeAt: this.playbacks.at(-1)?.position ?? 0,
            watchedPercent: Math.round((this.watchedSeconds() / durationSeconds) * 100),
          }
        : null,
      documents: isFirst ? example.documents : [],
      tests: isFirst ? example.tests : [],
      tasks: isFirst ? example.tasks : [],
      previous: name(index - 1),
      next: name(index + 1),
      ...(isFirst && this.lessonChange),
    };
  }

  private addLessons() {
    const localeOf = (query: URLSearchParams) => read(localeQuerySchema, query).locale;
    const mustBeCourse = (id: string) => {
      if (id !== examples.exampleLesson("en").courseId) throw new Refusal("NOT_FOUND");
    };
    this.on("GET /student-home", ({ context, query }) => {
      localeOf(query);
      this.learner(context, false);
      return ok(studentHomeSchema, this.home);
    });
    this.on("GET /my-courses/*", ({ context, query, parts: [id] }) => {
      this.learner(context);
      mustBeCourse(id!);
      return ok(studentCourseSchema, { ...examples.exampleStudentCourse(localeOf(query)), ...this.outlineChange });
    });
    this.on("GET /my-courses/*/lessons/*", ({ context, query, parts: [courseId, id] }) => {
      this.learner(context);
      mustBeCourse(courseId!);
      return ok(studentLessonSchema, this.lessonFor(id!, localeOf(query)));
    });
    this.on("PUT /my-courses/*/lessons/*/done", ({ context, request }) => {
      this.learner(context);
      this.lessonState = read(lessonDoneRequestSchema, this.body(request)).isDone ? "done" : "started";
      return { status: 204 };
    });
    this.on("POST /my-courses/*/lessons/*/playback", ({ context, request }) => {
      this.learner(context);
      const { replaces } = read(startPlaybackRequestSchema, this.body(request));
      const old = this.playbacks.at(-1);
      if (replaces && old?.id !== replaces) throw new Refusal("CONFLICT");
      const playback: Playback = { id: this.newId(), sequence: 0, position: old?.position ?? 0, watched: [] };
      this.playbacks.push(playback);
      return ok(
        playbackSchema,
        {
          playbackId: playback.id,
          player: { kind: "simulated", src: `/api/v1/simulated-videos/example?${this.playbacks.length}` },
          asksAgainAt: new Date(Date.now() + this.addressSeconds * 1000).toISOString(),
          resumeAt: playback.position,
          transcripts: this.transcriptsOf(["en", "zh-HK"]),
        },
        201,
      );
    });
    this.on("PUT /playbacks/*/progress", ({ context, request, parts: [id] }) => {
      this.learner(context);
      const { sequence, positionSeconds, watched } = read(progressRequestSchema, this.body(request));
      const playback = this.playbacks.find((candidate) => candidate.id === id);
      if (!playback) throw new Refusal("NOT_FOUND");
      if (sequence > playback.sequence) {
        playback.sequence = sequence;
        playback.position = positionSeconds;
        playback.watched.push(...watched);
      }
      const percent = Math.min(100, Math.round((this.watchedSeconds() / 12) * 100));
      if (percent >= 90) this.lessonState = "done";
      return ok(progressResponseSchema, { watchedPercent: percent, state: this.lessonState });
    });
  }
}
