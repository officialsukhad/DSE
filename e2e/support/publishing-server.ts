import type { BrowserContext, Request } from "@playwright/test";
import { courseDetailSchema, localeQuerySchema, type CourseDetail } from "../../src/contracts/catalogue";
import type { Permission } from "../../src/contracts/permissions";
import {
  contentActionRequestSchema,
  contentHistoryResponseSchema,
  contentItemSchema,
  contentKinds,
  contentListSchema,
  contentOrderRequestSchema,
  contentQuerySchema,
  contentReadySchemas,
  courseActionRequestSchema,
  courseReadySchema,
  createContentRequestSchema,
  createCourseRequestSchema,
  legalPageKeys,
  managedCourseSchema,
  managedCoursesQuerySchema,
  managedCoursesResponseSchema,
  managedSubjectSchema,
  managedSubjectsResponseSchema,
  pageKeys,
  saveContentRequestSchema,
  saveCourseRequestSchema,
  saveSubjectRequestSchema,
  type ContentDraft,
  type ContentKind,
  type CourseDraft,
  type ManagedCourse,
  type ManagedSubject,
} from "../../src/contracts/publishing";
import * as examples from "../../tests/support/catalogue-examples";
import { copyCourseRequestSchema, moveCourseRequestSchema } from "../../src/contracts/operations";
import { Refusal, type IdentityServer, type Reply } from "./identity-server";
import { ok, read, SiteServer } from "./site-server";

type Live<Draft> = { number: number; state: "published" | "withdrawn"; since: string; content: Draft };
type Working<Draft, State> = { number: number; state: State; publishAt: string | null; content: Draft };
type Course = {
  id: string;
  version: number;
  ownerId: string;
  ownerName: string;
  working: Working<CourseDraft, NonNullable<ManagedCourse["working"]>["state"]> | null;
  live: Live<CourseDraft> | null;
  archived: boolean;
  updatedAt: string;
  /** Who wrote or sent in the working version. They may not decide about it. */
  writers: Set<string>;
  history: ManagedCourse["history"];
};
type Content = {
  id: string;
  kind: ContentKind;
  version: number;
  working: Working<ContentDraft<ContentKind>, "draft" | "scheduled"> | null;
  live: Live<ContentDraft<ContentKind>> | null;
  archived: boolean;
  updatedAt: string;
  versions: { number: number; publishedAt: string; byName: string | null; content: ContentDraft<ContentKind> }[];
};

const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const editing: Record<ContentKind, Permission> = {
  pages: "page.edit",
  tutors: "page.edit",
  articles: "article.edit",
  faqs: "faq.edit",
  batches: "batch.manage",
  reviews: "review.moderate",
};
const publishing: Record<ContentKind, Permission> = { ...editing, pages: "page.publish", tutors: "page.publish", articles: "article.publish" };

/** Answers what staff ask in S03, beside what visitors ask. The rules are in docs/contracts/s03-publishing.md. */
export class PublishingServer extends SiteServer {
  readonly managed: Course[] = [];
  readonly content: Content[] = [];
  readonly subjects: ManagedSubject[] = examples.exampleOptions("en").subjects.map(({ key, name }, order) => ({
    key,
    version: 1,
    name: { en: name, "zh-HK": examples.exampleOptions("zh-HK").subjects[order]!.name },
    resultLevels: ["5**", "5*", "5"],
    levelsReviewed: false,
    hidden: false,
    order,
  }));
  private count = 0;

  constructor(identity: IdentityServer) {
    super(identity);
    for (const key of pageKeys) {
      this.addContent("pages", { key, title: { en: "", "zh-HK": "" }, summary: { en: "", "zh-HK": "" }, body: { en: [], "zh-HK": [] } });
    }
    this.addCourses();
    this.addSubjects();
    this.addSiteContent();
  }

  protected now() {
    return new Date().toISOString();
  }

  /** A course by someone else, unless the owner is given. */
  addCourse(content: CourseDraft, change: Partial<Course> = {}): Course {
    const course: Course = {
      id: uuid(++this.count),
      version: 1,
      ownerId: uuid(999),
      ownerName: "Test Tutor",
      working: { number: 1, state: "draft", publishAt: null, content },
      live: null,
      archived: false,
      updatedAt: this.now(),
      writers: new Set(),
      history: [],
      ...change,
    };
    this.managed.unshift(course);
    return course;
  }

  addContent<Kind extends ContentKind>(kind: Kind, content: ContentDraft<Kind>, isPublished = false): Content {
    const item: Content = {
      id: uuid(++this.count),
      kind,
      version: 1,
      working: isPublished ? null : { number: 1, state: "draft", publishAt: null, content },
      live: isPublished ? { number: 1, state: "published", since: this.now(), content } : null,
      archived: false,
      updatedAt: this.now(),
      versions: isPublished ? [{ number: 1, publishedAt: this.now(), byName: "Test Editor", content }] : [],
    };
    this.content.push(item);
    return item;
  }

  protected staff(context: BrowserContext, ...anyOf: Permission[]) {
    const viewer = this.identity.readyViewer(context);
    if (!viewer) throw new Refusal("UNAUTHENTICATED");
    if (!anyOf.some((permission) => viewer.permissions.includes(permission))) throw new Refusal("ACTION_FORBIDDEN");
    return { ...viewer, may: (permission: Permission) => viewer.permissions.includes(permission) };
  }

  protected body = (request: Request) => request.postDataJSON() as unknown;

  // ---- Courses ----

  private addCourses() {
    const find = (context: BrowserContext, id: string) => {
      const viewer = this.staff(context, "course.edit", "course.approve");
      const course = this.managed.find((candidate) => candidate.id === id);
      const isOwner = course?.ownerId === viewer.id && viewer.may("course.edit");
      if (!course || !(isOwner || viewer.may("course.approve"))) throw new Refusal("NOT_FOUND");
      const mayDecide = !isOwner && course.ownerId !== viewer.id && !course.writers.has(viewer.id);
      return { viewer, course, isOwner, mayDecide };
    };
    const actionsOf = ({ course: { working, live, archived }, isOwner, mayDecide }: ReturnType<typeof find>) => {
      const state = working?.state;
      const isPublic = live?.state === "published";
      const actions: ManagedCourse["actions"] = [];
      if (archived) return isOwner ? (["unarchive"] as const) : actions;
      if (isOwner && (state === "draft" || state === "returned")) actions.push("submit");
      if (isOwner && state === "inReview") actions.push("takeBack");
      if (mayDecide && state === "inReview") actions.push("approve", "return");
      if (mayDecide && (state === "approved" || state === "scheduled" || (!working && live?.state === "withdrawn"))) actions.push("publish");
      if (mayDecide && state === "scheduled") actions.push("takeBack");
      if (mayDecide && isPublic) actions.push("withdraw");
      if (isOwner && !isPublic && state !== "scheduled" && state !== "inReview") actions.push("archive");
      return actions;
    };
    const reply = (found: ReturnType<typeof find>, status = 200): Reply => {
      const { course, isOwner } = found;
      const { id, version, ownerName, working, live, archived, updatedAt, history } = course;
      return ok(
        managedCourseSchema,
        {
          id,
          version,
          ownerName,
          archived,
          updatedAt,
          history,
          working: working && { number: working.number, state: working.state, publishAt: working.publishAt },
          live: live && { number: live.number, state: live.state, since: live.since },
          content: (working ?? live)!.content,
          liveContent: working && live && JSON.stringify(live.content) !== JSON.stringify(working.content) ? live.content : null,
          slugFixed: live !== null,
          missingCourses: [],
          canEdit: isOwner && !archived && working?.state !== "inReview" && working?.state !== "scheduled",
          actions: [...actionsOf(found)],
        },
        status,
      );
    };

    this.on("GET /managed-courses", ({ context, query }) => {
      const asked = read(managedCoursesQuerySchema, query);
      const viewer = this.staff(context, asked.view === "own" ? "course.edit" : "course.approve");
      const items = this.managed
        .filter(
          ({ ownerId, working, live, archived }) =>
            (asked.view === "all" || ownerId === viewer.id) &&
            archived === asked.archived &&
            (!asked.working || working?.state === asked.working) &&
            (!asked.live || live?.state === asked.live),
        )
        .map(({ id, version, ownerName, working, live, archived, updatedAt }) => {
          const { title, type, subject } = (working ?? live)!.content;
          return {
            id,
            version,
            ownerName,
            archived,
            updatedAt,
            title,
            type,
            subject,
            working: working && { number: working.number, state: working.state, publishAt: working.publishAt },
            live: live && { number: live.number, state: live.state, since: live.since },
          };
        });
      return ok(managedCoursesResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /managed-courses", ({ context, request }) => {
      const viewer = this.staff(context, "course.create");
      const start = read(createCourseRequestSchema, this.body(request));
      const content = { ...examples.emptyDraft, ...start };
      const course = this.addCourse(content, { ownerId: viewer.id, ownerName: "Tai Man Chan", writers: new Set([viewer.id]) });
      return reply(find(context, course.id), 201);
    });
    this.on("POST /managed-courses/*/copies", ({ context, request, parts: [id] }) => {
      const { course, viewer, isOwner } = find(context, id!);
      if (!isOwner) throw new Refusal("ACTION_FORBIDDEN");
      const { title } = read(copyCourseRequestSchema, this.body(request));
      const content = { ...structuredClone((course.working ?? course.live)!.content), title, slug: null, price: null };
      return reply(find(context, this.addCourse(content, { ownerId: viewer.id, ownerName: "Tai Man Chan", writers: new Set([viewer.id]) }).id), 201);
    });
    this.on("POST /managed-courses/*/owner", ({ context, request, parts: [id] }) => {
      this.staff(context, "role.grant");
      const { course } = find(context, id!);
      const { version, tutorId } = read(moveCourseRequestSchema, this.body(request));
      if (version !== course.version) throw new Refusal("CONFLICT");
      const missing = this.identity.missingProof(context);
      if (missing) throw new Refusal(missing);
      Object.assign(course, { ownerId: tutorId, ownerName: "Second Tutor", version: version + 1 });
      return { status: 204 };
    });
    this.on("GET /managed-courses/*", ({ context, parts: [id] }) => reply(find(context, id!)));
    this.on("PUT /managed-courses/*/draft", ({ context, request, parts: [id] }) => {
      const { version, content } = read(saveCourseRequestSchema, this.body(request));
      const found = find(context, id!);
      const { course, viewer, isOwner } = found;
      if (!isOwner) throw new Refusal("ACTION_FORBIDDEN");
      if (version !== course.version || course.archived || ["inReview", "scheduled"].includes(course.working?.state ?? "")) {
        throw new Refusal("CONFLICT");
      }
      if (this.managed.some((other) => other !== course && content.slug && (other.working ?? other.live)!.content.slug === content.slug)) {
        throw new Refusal("VALIDATION_FAILED", [{ path: "content.slug", code: "ALREADY_USED" }]);
      }
      const number = course.working?.number ?? (course.live?.number ?? 0) + 1;
      course.working = { number, state: "draft", publishAt: null, content };
      course.version++;
      course.updatedAt = this.now();
      course.writers.add(viewer.id);
      return reply(find(context, id!));
    });
    this.on("GET /managed-courses/*/preview", ({ context, query, parts: [id] }) => {
      const { course } = find(context, id!);
      const { locale } = read(localeQuerySchema, query);
      const content = (course.working ?? course.live)!.content;
      if (!courseReadySchema.safeParse(content).success) throw new Refusal("VALIDATION_FAILED", [{ path: "slug", code: "REQUIRED" }]);
      const subject = this.subjects.find(({ key }) => key === content.subject)!;
      const minutes = content.modules.flatMap(({ lessons }) => lessons.map((lesson) => lesson.minutes));
      const detail: CourseDetail = {
        ...examples.exampleCourseDetail(locale),
        id: course.id,
        slug: content.slug!,
        title: content.title[locale],
        summary: content.summary[locale],
        type: content.type,
        subject: { key: subject.key, name: subject.name[locale] },
        price: content.price!,
        lessonCount: minutes.length,
        totalMinutes: minutes.includes(null) || minutes.length === 0 ? null : minutes.reduce<number>((sum, next) => sum + next!, 0),
        description: content.description[locale],
        objectives: content.objectives.map((objective) => objective[locale]),
        modules: content.modules.map((module) => ({
          id: module.id,
          title: module.title[locale],
          lessons: module.lessons.map(({ id: lessonId, title, minutes: length }) => ({ id: lessonId, title: title[locale], minutes: length })),
        })),
        batches: [],
      };
      return ok(courseDetailSchema, detail);
    });
    this.on("POST /managed-courses/*/actions", ({ context, request, parts: [id] }) => {
      const asked = read(courseActionRequestSchema, this.body(request));
      const found = find(context, id!);
      const { course, viewer } = found;
      if (asked.version !== course.version || !actionsOf(found).some((action) => action === asked.action)) throw new Refusal("CONFLICT");
      if (asked.action === "approve" || asked.action === "publish") this.requireProof(context);
      const { working } = course;
      switch (asked.action) {
        case "submit":
          if (!courseReadySchema.safeParse(working!.content).success) {
            throw new Refusal("VALIDATION_FAILED", [{ path: "slug", code: "REQUIRED" }]);
          }
          working!.state = "inReview";
          course.writers.add(viewer.id);
          break;
        case "takeBack":
          working!.state = working!.state === "scheduled" ? "approved" : "draft";
          working!.publishAt = null;
          break;
        case "approve":
          working!.state = "approved";
          break;
        case "return":
          working!.state = "returned";
          break;
        case "publish":
          if (!working) course.live!.state = "published";
          else if (asked.publishAt && Date.parse(asked.publishAt) > Date.now()) {
            working.state = "scheduled";
            working.publishAt = asked.publishAt;
          } else {
            course.live = { number: working.number, state: "published", since: this.now(), content: working.content };
            course.working = null;
            course.writers.clear();
          }
          break;
        case "withdraw":
          course.live!.state = "withdrawn";
          break;
        default:
          course.archived = asked.action === "archive";
      }
      course.version++;
      course.updatedAt = this.now();
      course.history.unshift({
        at: course.updatedAt,
        action: asked.action,
        number: (working ?? course.live)!.number,
        byName: "Tai Man Chan",
        note: "note" in asked ? asked.note : null,
      });
      return reply(find(context, id!));
    });
  }

  private requireProof(context: BrowserContext) {
    const missing = this.identity.missingProof(context);
    if (missing) throw new Refusal(missing);
  }

  // ---- Subjects ----

  private addSubjects() {
    this.on("GET /admin/subjects", ({ context }) => {
      this.staff(context, "category.manage", "course.edit");
      return ok(managedSubjectsResponseSchema, { items: this.subjects });
    });
    this.on("PUT /admin/subjects/*", ({ context, request, parts: [key] }) => {
      this.staff(context, "category.manage");
      const change = read(saveSubjectRequestSchema, this.body(request));
      const subject = this.subjects.find((candidate) => candidate.key === key);
      if (!subject) throw new Refusal("NOT_FOUND");
      if (subject.version !== change.version) throw new Refusal("CONFLICT");
      Object.assign(subject, change, { version: change.version + 1 });
      return ok(managedSubjectSchema, subject);
    });
  }

  // ---- Site content ----

  private addSiteContent() {
    const kindOf = (kind: string): ContentKind => {
      const known = contentKinds.find((candidate) => candidate === kind);
      if (!known) throw new Refusal("NOT_FOUND");
      return known;
    };
    const find = (context: BrowserContext, kindName: string, id: string) => {
      const kind = kindOf(kindName);
      const viewer = this.staff(context, editing[kind]);
      const item = this.content.find((candidate) => candidate.kind === kind && candidate.id === id);
      if (!item) throw new Refusal("NOT_FOUND");
      const text = (item.working ?? item.live)!.content;
      const key = "key" in text ? text.key : null;
      const isLegal = legalPageKeys.some((legal) => legal === key);
      return {
        item,
        key,
        isLegal,
        mayPublish: viewer.may(isLegal ? "policy.publish" : publishing[kind]),
        /** Replaced, never taken down. */
        isAcceptedByAll: key === "terms" || key === "privacy",
      };
    };
    const actionsOf = ({ item: { working, live, archived, versions, kind }, mayPublish, isAcceptedByAll }: ReturnType<typeof find>) => {
      const isPublic = live?.state === "published";
      if (archived) return ["unarchive"] as const;
      return [
        ...(mayPublish && (working || live?.state === "withdrawn") ? (["publish"] as const) : []),
        ...(mayPublish && isPublic && !isAcceptedByAll ? (["withdraw"] as const) : []),
        ...(versions.length > 0 ? (["restore"] as const) : []),
        ...(kind !== "pages" && !isPublic && working?.state !== "scheduled" ? (["archive"] as const) : []),
      ];
    };
    const status = ({ id, version, working, live, archived, updatedAt }: Content) => ({
      id,
      version,
      archived,
      updatedAt,
      working: working && { number: working.number, state: working.state, publishAt: working.publishAt },
      live: live && { number: live.number, state: live.state, since: live.since },
    });
    const titleOf = (text: ContentDraft<ContentKind>) => {
      if ("displayName" in text) return { en: text.displayName, "zh-HK": text.displayName };
      return "question" in text ? text.question : "name" in text ? text.name : text.title;
    };
    const reply = (found: ReturnType<typeof find>, code = 200) => {
      const { item } = found;
      return ok(
        contentItemSchema(item.kind),
        {
          ...status(item),
          canEdit: !item.archived,
          actions: [...actionsOf(found)],
          slugFixed: item.live !== null && (item.kind === "articles" || item.kind === "tutors"),
          content: (item.working ?? item.live)!.content as never,
        },
        code,
      );
    };

    this.on("GET /site-content/*", ({ context, query, parts: [name] }) => {
      const kind = kindOf(name!);
      const viewer = this.staff(context, editing[kind], ...(kind === "tutors" ? (["course.edit"] as const) : []));
      const asked = read(contentQuerySchema, query);
      const isPicking = !viewer.may(editing[kind]);
      const items = this.content
        .filter(
          (item) =>
            item.kind === kind &&
            item.archived === asked.archived &&
            (!asked.working || item.working?.state === asked.working) &&
            (!asked.live || item.live?.state === asked.live) &&
            (!isPicking || item.live?.state === "published"),
        )
        .map((item) => {
          const text = (isPicking ? item.live : (item.working ?? item.live))!.content;
          return {
            ...status(item),
            ...(isPicking && { working: null }),
            canEdit: !isPicking && !item.archived,
            actions: isPicking ? [] : [...actionsOf(find(context, kind, item.id))],
            title: titleOf(text),
            pageKey: "key" in text ? text.key : null,
          };
        });
      return ok(contentListSchema, { items, nextCursor: null });
    });
    this.on("POST /site-content/*", ({ context, request, parts: [name] }) => {
      const kind = kindOf(name!);
      this.staff(context, editing[kind]);
      if (kind === "pages") throw new Refusal("ACTION_FORBIDDEN");
      const { content } = read(createContentRequestSchema(kind), this.body(request));
      return reply(find(context, kind, this.addContent(kind, content).id), 201);
    });
    this.on("PUT /site-content/*/order", ({ context, request, parts: [name] }) => {
      const kind = kindOf(name!);
      this.staff(context, publishing[kind]);
      const { from, to } = read(contentOrderRequestSchema, this.body(request));
      const items = this.content.filter((item) => item.kind === kind && !item.archived);
      if (items.map(({ id }) => id).join() !== from.join()) throw new Refusal("CONFLICT");
      const sorted = to.map((id) => items.find((item) => item.id === id)!);
      const others = this.content.filter((item) => !items.includes(item));
      this.content.splice(0, this.content.length, ...others, ...sorted);
      return { status: 204 };
    });
    this.on("GET /site-content/*/*", ({ context, parts: [kind, id] }) => reply(find(context, kind!, id!)));
    this.on("PUT /site-content/*/*/draft", ({ context, request, parts: [kind, id] }) => {
      const { item } = find(context, kind!, id!);
      const { version, content } = read(saveContentRequestSchema(item.kind), this.body(request));
      if (version !== item.version || item.archived) throw new Refusal("CONFLICT");
      item.working = { number: item.working?.number ?? (item.live?.number ?? 0) + 1, state: "draft", publishAt: null, content };
      item.version++;
      item.updatedAt = this.now();
      return reply(find(context, kind!, id!));
    });
    this.on("GET /site-content/*/*/history", ({ context, parts: [kind, id] }) => {
      const { item } = find(context, kind!, id!);
      const items = item.versions.map(({ number, publishedAt, byName, content }) => ({ number, publishedAt, byName, title: titleOf(content) }));
      return ok(contentHistoryResponseSchema, { items, nextCursor: null });
    });
    this.on("POST /site-content/*/*/actions", ({ context, request, parts: [kind, id] }) => {
      const asked = read(contentActionRequestSchema, this.body(request));
      const found = find(context, kind!, id!);
      const { item, key, isLegal } = found;
      if (asked.version !== item.version || !actionsOf(found).some((action) => action === asked.action)) throw new Refusal("CONFLICT");
      const { working } = item;
      if (asked.action === "publish") {
        if (isLegal) this.requireProof(context);
        const { content } = (working ?? item.live)!;
        if (!contentReadySchemas[item.kind].safeParse(content).success) {
          throw new Refusal("VALIDATION_FAILED", [{ path: "title.en", code: "REQUIRED" }]);
        }
        if (!working) item.live!.state = "published";
        else if (asked.publishAt && Date.parse(asked.publishAt) > Date.now()) {
          working.state = "scheduled";
          working.publishAt = asked.publishAt;
        } else {
          item.live = { number: working.number, state: "published", since: this.now(), content };
          item.versions.unshift({ number: working.number, publishedAt: this.now(), byName: "Tai Man Chan", content });
          if (key === "terms" || key === "privacy") this.identity.terms = { ...this.identity.terms, [key]: String(working.number) };
          item.working = null;
        }
      } else if (asked.action === "withdraw") item.live!.state = "withdrawn";
      else if (asked.action === "restore") {
        const old = item.versions.find(({ number }) => number === asked.number);
        if (!old) throw new Refusal("NOT_FOUND");
        const number = working?.number ?? item.live!.number + 1;
        item.working = { number, state: "draft", publishAt: null, content: old.content };
      } else item.archived = asked.action === "archive";
      item.version++;
      item.updatedAt = this.now();
      return reply(find(context, kind!, id!));
    });
  }
}
