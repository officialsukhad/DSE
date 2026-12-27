import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Route } from "@playwright/test";
import { materialReviewQuerySchema, materialReviewSchema, type MaterialReview } from "../../src/contracts/material-review";
import {
  availableMaterialsSchema,
  captionsRequestSchema,
  courseItemActionSchema,
  courseItemsQuerySchema,
  createDocumentRequestSchema,
  createVideoRequestSchema,
  fileSchema,
  learningOptionsSchema,
  managedDocumentSchema,
  managedDocumentsResponseSchema,
  managedVideoSchema,
  managedVideosResponseSchema,
  newFileRequestSchema,
  newFileResponseSchema,
  saveDocumentRequestSchema,
  saveVideoRequestSchema,
  uploadSchema,
  videoActionRequestSchema,
  videoPreviewSchema,
  videoUploadResponseSchema,
  type AvailableMaterials,
  type FileRecord,
  type LearningOptions,
  type ManagedDocument,
  type ManagedVideo,
  type Upload,
} from "../../src/contracts/materials";
import * as examples from "../../tests/support/learning-examples";
import { CommerceServer } from "./commerce-server";
import { Refusal, type IdentityServer } from "./identity-server";
import { islandNotes } from "./made-up-pdf";
import { ok, read } from "./site-server";

const uuid = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const madeUpVideo = readFileSync(join(import.meta.dirname, "made-up-video.webm"));
const videoAddress = "/api/v1/simulated-videos/example";
/** Outside this site, as the video company's would be. Nothing is ever sent there. */
const tusAddress = "https://uploads.example.invalid/files";
const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();

type StoredFile = { record: FileRecord; content: Buffer | null; ownerId: string | null };

/** What a site without a service for files or videos says, and what the tests change. */
export class MaterialsServer extends CommerceServer {
  options: LearningOptions = { staffHelp: false, canUploadFiles: true, canUploadVideos: true };
  readonly files = new Map<string, StoredFile>();
  readonly videos: ManagedVideo[] = [];
  readonly documents: ManagedDocument[] = [];
  /** What the check of the next files finds. `checking` never ends. */
  fileCheck: "ready" | "checking" | NonNullable<FileRecord["refusedBecause"]> = "ready";
  /** What the video company makes of the next videos. */
  videoResult: "processing" | "ready" | "failed" = "ready";
  uploadsBy: Upload["kind"] = "put";
  /** Bytes that arrived, by the address they were sent to. */
  readonly arrived = new Map<string, number>();
  /** The next upload breaks off. */
  breaksUpload = false;
  /** An item that a course version uses, so it cannot be archived. */
  readonly inUse = new Set<string>();
  private newIds = 0;

  constructor(identity: IdentityServer) {
    super(identity);
    this.addFile(examples.exampleFile, islandNotes);
    this.addFiles();
    this.addVideos();
    this.addDocuments();
    this.addMaterials();
  }

  protected newId = () => uuid(++this.newIds);

  addFile(record: FileRecord, content: Buffer, ownerId: string | null = null) {
    this.files.set(record.id, { record, content, ownerId });
  }

  /** Tests, and what later parts add. */
  protected otherMaterials(courseId: string): AvailableMaterials["items"] {
    void courseId;
    return [];
  }
  protected otherReview(id: string, number: number): MaterialReview | null {
    void id;
    void number;
    return null;
  }

  override async attach(context: BrowserContext) {
    await super.attach(context);
    await context.route("**/api/v1/files/*/content*", (route) => this.answerContent(context, route));
    await context.route(`**${videoAddress}*`, (route) => sendPart(route, madeUpVideo, "video/webm"));
    await context.route("**/api/v1/simulated-videos/uploads/*", (route) => this.receive(route));
    await context.route(`${tusAddress}**`, (route) => this.receiveInParts(route));
  }

  private async answerContent(context: BrowserContext, route: Route) {
    const request = route.request();
    if (request.method() === "PUT") return this.receive(route);
    const id = new URL(request.url()).pathname.split("/").at(-2)!;
    const file = this.files.get(id);
    const viewer = this.identity.readyViewer(context);
    if (!viewer || !file?.content || file.record.state !== "ready" || !this.mayRead(context, id)) return route.fulfill({ status: 404, json: {} });
    return sendPart(route, file.content, file.record.type);
  }

  protected mayRead(context: BrowserContext, fileId: string) {
    void context;
    return this.files.has(fileId);
  }

  /** One `PUT` of a whole file. */
  private async receive(route: Route) {
    if (this.breaksUpload) {
      this.breaksUpload = false;
      return route.abort("connectionreset");
    }
    const address = new URL(route.request().url()).pathname;
    // The browser does not tell a test how large a file is, only that there was one.
    const content = route.request().postDataBuffer();
    this.arrived.set(address, content?.length ?? 0);
    const id = address.split("/").at(address.endsWith("/content") ? -2 : -1)!;
    const file = this.files.get(id);
    if (file) file.content = content ?? islandNotes;
    this.videoArrived(id);
    return route.fulfill({ status: 204 });
  }

  /** The tus protocol: https://tus.io/protocols/resumable-upload */
  private async receiveInParts(route: Route) {
    const request = route.request();
    const address = new URL(request.url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Expose-Headers": "Location, Upload-Offset, Tus-Resumable",
      "Tus-Resumable": "1.0.0",
    };
    if (request.method() === "POST") {
      const id = request.headers()["x-made-up-video"]!;
      return route.fulfill({ status: 201, headers: { ...headers, Location: `${tusAddress}/${id}` } });
    }
    const length = Number(request.headers()["content-length"] ?? request.postDataBuffer()?.length ?? 0);
    const offset = Number(request.headers()["upload-offset"] ?? 0) + length;
    this.arrived.set(address, offset);
    this.videoArrived(address.split("/").at(-1)!);
    return route.fulfill({ status: 204, headers: { ...headers, "Upload-Offset": String(offset) } });
  }

  private videoArrived(id: string) {
    const video = this.videos.find((candidate) => candidate.id === id);
    if (video) this.change(video, { state: "processing" });
  }

  protected change<Item extends { version: number; updatedAt: string }>(item: Item, part: Partial<Item>) {
    Object.assign(item, part, { version: item.version + 1, updatedAt: this.now() });
  }

  /** The tutor's own course, or "not found". */
  protected ownCourse(context: BrowserContext, courseId: string, ...anyOf: Parameters<MaterialsServer["staff"]>[1][]) {
    const viewer = this.staff(context, ...anyOf);
    const course = this.managed.find(({ id }) => id === courseId);
    if (!course || course.ownerId !== viewer.id) throw new Refusal("NOT_FOUND");
    return course;
  }

  private addFiles() {
    this.on("GET /learning-options", () => ok(learningOptionsSchema, this.options));
    this.on("POST /files", ({ context, request }) => {
      const viewer = this.identity.readyViewer(context);
      if (!viewer) throw new Refusal("UNAUTHENTICATED");
      if (!this.options.canUploadFiles) throw new Refusal("FEATURE_UNAVAILABLE");
      const asked = read(newFileRequestSchema, this.body(request));
      const record: FileRecord = { id: this.newId(), ...asked, state: "waiting", refusedBecause: null };
      this.files.set(record.id, { record, content: null, ownerId: viewer.id });
      const upload = read(uploadSchema, { kind: "put", url: `/api/v1/files/${record.id}/content`, headers: { "Content-Type": asked.type }, expiresAt: inAnHour() });
      return ok(newFileResponseSchema, { file: record, upload }, 201);
    });
    const mine = (context: BrowserContext, id: string) => {
      const viewer = this.identity.readyViewer(context);
      const file = this.files.get(id);
      if (!viewer || !file || (file.ownerId !== viewer.id && file.record.state !== "ready")) throw new Refusal("NOT_FOUND");
      return file;
    };
    this.on("POST /files/*/complete", ({ context, parts: [id] }) => {
      const file = mine(context, id!);
      if (!file.content) throw new Refusal("CONFLICT");
      file.record = { ...file.record, state: "checking" };
      return ok(fileSchema, file.record);
    });
    this.on("GET /files/*", ({ context, parts: [id] }) => {
      const file = mine(context, id!);
      if (file.record.state === "checking" && this.fileCheck !== "checking") {
        file.record =
          this.fileCheck === "ready"
            ? { ...file.record, state: "ready" }
            : { ...file.record, state: "refused", refusedBecause: this.fileCheck };
      }
      return ok(fileSchema, file.record);
    });
  }

  private addVideos() {
    const find = (context: BrowserContext, id: string) => {
      const viewer = this.staff(context, "video.manage", "course.approve");
      const video = this.videos.find((candidate) => candidate.id === id);
      const course = this.managed.find((candidate) => candidate.id === video?.courseId);
      if (!video || !course || (course.ownerId !== viewer.id && !viewer.may("course.approve"))) throw new Refusal("NOT_FOUND");
      return video;
    };
    const uploadFor = (video: ManagedVideo): Upload =>
      this.uploadsBy === "put"
        ? { kind: "put", url: `/api/v1/simulated-videos/uploads/${video.id}`, headers: {}, expiresAt: inAnHour() }
        : { kind: "tus", endpoint: tusAddress, headers: { "X-Made-Up-Video": video.id }, expiresAt: inAnHour() };
    this.on("GET /videos", ({ context, query }) => {
      const { courseId, archived } = read(courseItemsQuerySchema, query);
      this.ownCourse(context, courseId, "video.manage");
      const items = this.videos.filter((video) => video.courseId === courseId && video.archived === archived);
      return ok(managedVideosResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /videos", ({ context, request }) => {
      const { courseId, title } = read(createVideoRequestSchema, this.body(request));
      this.ownCourse(context, courseId, "video.manage");
      if (!this.options.canUploadVideos) throw new Refusal("FEATURE_UNAVAILABLE");
      const video: ManagedVideo = {
        ...examples.exampleVideo,
        id: this.newId(),
        courseId,
        version: 1,
        title,
        state: "waiting",
        durationSeconds: null,
        chapters: [],
        captions: [],
        updatedAt: this.now(),
      };
      this.videos.unshift(video);
      return ok(videoUploadResponseSchema, { video, upload: uploadFor(video) }, 201);
    });
    this.on("GET /videos/*", ({ context, parts: [id] }) => {
      const video = find(context, id!);
      if (video.state === "processing" && this.videoResult !== "processing") {
        this.change(video, { state: this.videoResult, durationSeconds: this.videoResult === "ready" ? 12 : null });
      }
      return ok(managedVideoSchema, video);
    });
    this.on("PUT /videos/*", ({ context, request, parts: [id] }) => {
      const video = find(context, id!);
      const { version, title, chapters } = read(saveVideoRequestSchema, this.body(request));
      if (version !== video.version || video.archived) throw new Refusal("CONFLICT");
      this.change(video, { title, chapters });
      return ok(managedVideoSchema, video);
    });
    this.on("POST /videos/*/upload", ({ context, parts: [id] }) => {
      const video = find(context, id!);
      if (video.state === "processing" || video.state === "ready") throw new Refusal("CONFLICT");
      this.change(video, { state: "waiting" });
      return ok(videoUploadResponseSchema, { video, upload: uploadFor(video) });
    });
    this.on("POST /videos/*/actions", ({ context, request, parts: [id] }) => {
      const video = find(context, id!);
      const { action, version } = read(videoActionRequestSchema, this.body(request));
      if (version !== video.version) throw new Refusal("CONFLICT");
      if (action === "archive" && this.inUse.has(video.id)) throw new Refusal("ACTION_FORBIDDEN");
      this.change(video, { archived: action === "archive" });
      return ok(managedVideoSchema, video);
    });
    this.on("PUT /videos/*/captions/*", ({ context, request, parts: [id, language] }) => {
      const video = find(context, id!);
      read(captionsRequestSchema, this.body(request));
      this.change(video, { captions: [...new Set([...video.captions, language as "en"])] });
      return ok(managedVideoSchema, video);
    });
    this.on("DELETE /videos/*/captions/*", ({ context, parts: [id, language] }) => {
      const video = find(context, id!);
      this.change(video, { captions: video.captions.filter((other) => other !== language) });
      return ok(managedVideoSchema, video);
    });
    this.on("POST /videos/*/preview", ({ context, parts: [id] }) => {
      const video = find(context, id!);
      if (video.state !== "ready") throw new Refusal("CONFLICT");
      return ok(videoPreviewSchema, { ...examples.exampleVideoPreview, asksAgainAt: inAnHour(), transcripts: this.transcriptsOf(video.captions) });
    });
  }

  protected transcriptsOf = (languages: ManagedVideo["captions"]) =>
    languages.map((language) => ({
      language,
      cues: (language === "en" ? ["The first made-up line.", "The second line.", "The last line."] : ["第一句虛構對白。", "第二句。", "最後一句。"]).map(
        (text, index) => ({ from: index * 3, to: index * 3 + 2.5, text }),
      ),
    }));

  private addDocuments() {
    const find = (context: BrowserContext, id: string) => {
      const document = this.documents.find((candidate) => candidate.id === id);
      if (!document) throw new Refusal("NOT_FOUND");
      this.ownCourse(context, document.courseId, "course.edit");
      return document;
    };
    /** What the reply does not have. */
    const drafts = new Map<string, { pages: number | null; change: string }>();
    const fileOf = (fileId: string | null) => {
      const record = fileId === null ? null : this.files.get(fileId)?.record;
      if (record === undefined || (record && (record.state !== "ready" || record.purpose !== "document"))) {
        throw new Refusal("VALIDATION_FAILED", [{ path: "fileId", code: "INVALID_FORMAT" }]);
      }
      return record;
    };
    this.on("GET /managed-documents", ({ context, query }) => {
      const { courseId, archived } = read(courseItemsQuerySchema, query);
      this.ownCourse(context, courseId, "course.edit");
      const items = this.documents.filter((document) => document.courseId === courseId && document.archived === archived);
      return ok(managedDocumentsResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /managed-documents", ({ context, request }) => {
      const { courseId, title, language, fileId, pages } = read(createDocumentRequestSchema, this.body(request));
      this.ownCourse(context, courseId, "course.edit");
      const document: ManagedDocument = {
        ...examples.exampleDocument,
        id: this.newId(),
        courseId,
        version: 1,
        title,
        language,
        file: fileOf(fileId),
        pages,
        latest: null,
        hasChanges: false,
        updatedAt: this.now(),
        versions: [],
      };
      drafts.set(document.id, { pages, change: "" });
      this.documents.unshift(document);
      return ok(managedDocumentSchema, document, 201);
    });
    this.on("GET /managed-documents/*", ({ context, parts: [id] }) => ok(managedDocumentSchema, find(context, id!)));
    this.on("PUT /managed-documents/*", ({ context, request, parts: [id] }) => {
      const document = find(context, id!);
      const { version, title, language, fileId, pages, change } = read(saveDocumentRequestSchema, this.body(request));
      if (version !== document.version || document.archived) throw new Refusal("CONFLICT");
      drafts.set(document.id, { pages, change });
      this.change(document, { title, language, file: fileOf(fileId), pages, hasChanges: document.latest !== null });
      return ok(managedDocumentSchema, document);
    });
    this.on("POST /managed-documents/*/actions", ({ context, request, parts: [id] }) => {
      const document = find(context, id!);
      const { action, version } = read(courseItemActionSchema, this.body(request));
      if (version !== document.version) throw new Refusal("CONFLICT");
      if (action === "finish") {
        const { pages, change } = drafts.get(document.id) ?? { pages: null, change: "" };
        if (!document.file || !pages) throw new Refusal("VALIDATION_FAILED", [{ path: "fileId", code: "REQUIRED" }]);
        const number = (document.latest ?? 0) + 1;
        const finished = { number, fileId: document.file.id, pages, finishedAt: this.now(), change };
        this.change(document, { latest: number, hasChanges: false, versions: [finished, ...document.versions] });
      } else {
        if (action === "archive" && this.inUse.has(document.id)) throw new Refusal("ACTION_FORBIDDEN");
        this.change(document, { archived: action === "archive" });
      }
      return ok(managedDocumentSchema, document);
    });
  }

  private addMaterials() {
    this.on("GET /managed-courses/*/materials", ({ context, parts: [id] }) => {
      this.ownCourse(context, id!, "course.edit");
      const items: AvailableMaterials["items"] = [
        ...this.videos
          .filter(({ courseId, archived }) => courseId === id && !archived)
          .map((video) => ({ kind: "video" as const, id: video.id, title: video.title, latest: null, isReady: video.state === "ready" })),
        ...this.documents
          .filter(({ courseId, archived }) => courseId === id && !archived)
          .map(({ id: documentId, title, latest }) => ({ kind: "document" as const, id: documentId, title, latest, isReady: latest !== null })),
        ...this.otherMaterials(id!),
      ];
      return ok(availableMaterialsSchema, { items });
    });
    this.on("GET /managed-courses/*/materials/*", ({ context, query, parts: [courseId, id] }) => {
      const viewer = this.staff(context, "course.edit", "course.approve");
      const course = this.managed.find((candidate) => candidate.id === courseId);
      const named = [course?.working?.content, course?.live?.content].flatMap(
        (content) => content?.modules.flatMap(({ lessons }) => lessons.flatMap(({ materials }) => materials ?? [])) ?? [],
      );
      if (!course || (course.ownerId !== viewer.id && !named.some((material) => material.id === id))) throw new Refusal("NOT_FOUND");
      const { number } = read(materialReviewQuerySchema, query);
      const video = this.videos.find((candidate) => candidate.id === id);
      if (video) return ok(materialReviewSchema, { kind: "video", video });
      const document = this.documents.find((candidate) => candidate.id === id);
      const version = document?.versions.find((candidate) => candidate.number === number);
      if (document && version) return ok(materialReviewSchema, { kind: "document", number: version.number, document, fileId: version.fileId });
      const other = this.otherReview(id!, number ?? 0);
      if (!other) throw new Refusal("NOT_FOUND");
      return ok(materialReviewSchema, other);
    });
  }
}

/** Sends a file as a server does, also a part of it, which is how a video is moved to another place. */
function sendPart(route: Route, content: Buffer, type: string) {
  const headers = { "Content-Type": type, "Accept-Ranges": "bytes" };
  const match = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers()["range"] ?? "");
  if (!match) return route.fulfill({ status: 200, headers, body: content });
  const from = Number(match[1]);
  const to = match[2] ? Math.min(Number(match[2]), content.length - 1) : content.length - 1;
  return route.fulfill({
    status: 206,
    headers: { ...headers, "Content-Range": `bytes ${from}-${to}/${content.length}` },
    body: content.subarray(from, to + 1),
  });
}
