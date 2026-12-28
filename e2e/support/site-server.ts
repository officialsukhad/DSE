import type { BrowserContext, Request, Route } from "@playwright/test";
import type { z } from "zod";
import { idempotencyHeader, idempotencyKeySchema, type FieldError } from "../../src/contracts/api";
import {
  batchesResponseSchema,
  batchQuerySchema,
  catalogueOptionsSchema,
  subjectsResponseSchema,
  courseDetailSchema,
  courseQuerySchema,
  coursesResponseSchema,
  localeQuerySchema,
  relatedCoursesResponseSchema,
  savedCoursesResponseSchema,
  searchQuerySchema,
  searchResponseSchema,
  wishlistQuerySchema,
  wishlistResponseSchema,
  type CourseDetail,
  type CourseSummary,
} from "../../src/contracts/catalogue";
import type { ErrorCode } from "../../src/contracts/errors";
import {
  articleSchema,
  articlesResponseSchema,
  faqQuerySchema,
  faqsResponseSchema,
  publicListQuerySchema,
  publicPageSchema,
  publicPagesResponseSchema,
  reviewsResponseSchema,
  tutorsResponseSchema,
  type PublicPage,
  type Review,
} from "../../src/contracts/site-content";
import type { Locale } from "../../src/i18n/locales";
import * as examples from "../../tests/support/catalogue-examples";
import { refusalReply, Refusal, type IdentityServer, type Reply } from "./identity-server";

type Received = { method: string; path: string; query: URLSearchParams; key: string | undefined; body: unknown };

/** A request, already matched to its address. */
export type Asked = {
  context: BrowserContext;
  request: Request;
  query: URLSearchParams;
  /** The parts of the address that the pattern left open. */
  parts: string[];
};
type Handler = (asked: Asked) => Reply;

/**
 * Answers the S03 requests as docs/contracts/s03-publishing.md says, for what a real server cannot be told to do.
 * It checks every request and reply with the shared schemas, and passes everything else to the identity server.
 * It proves what the pages do. It proves nothing about the real server.
 */
export class SiteServer {
  readonly received: Received[] = [];
  /** What visitors can read. A test may empty or change it. */
  courses: (locale: Locale) => CourseSummary[] = examples.exampleCourses;
  detail: (slug: string, locale: Locale) => CourseDetail | null = (slug, locale) => {
    const course = this.courses(locale).find((candidate) => candidate.slug === slug);
    const example = examples.exampleCourseDetail(locale);
    return course ? { ...example, ...course, batches: course.slug === example.slug ? example.batches : [] } : null;
  };
  reviews: (locale: Locale) => Review[] = (locale) => [examples.exampleReview(locale)];
  pages: (locale: Locale) => PublicPage[] = (locale) => [examples.examplePage(locale)];
  hasContent = true;
  readonly saved = { wishlist: new Set<string>(), waitlist: new Set<string>() };

  protected readonly handlers: [pattern: RegExp, handler: Handler][] = [];
  private readonly next = new Map<string, Refusal | "lost">();
  private readonly held = new Map<string, Promise<void>>();
  private readonly repeated = new Map<string, Reply>();

  /** What a Super admin put on the home page. */
  protected featuredIds(): string[] {
    return [];
  }

  constructor(readonly identity: IdentityServer) {
    this.addPublic();
    this.addStudent();
  }

  /** `name` is a method and an address, such as `PUT /wishlist/x`. */
  refuseNext(name: string, code: ErrorCode, options: { fields?: FieldError[]; retryAfterSeconds?: number } = {}) {
    this.next.set(name, new Refusal(code, options.fields, options.retryAfterSeconds));
  }
  /** The next one does its work, and its reply never arrives. */
  loseNext(name: string) {
    this.next.set(name, "lost");
  }
  /** Keeps back the reply to an address, query included, until the returned function is called. */
  hold(address: string): () => void {
    let release = () => {};
    this.held.set(address, new Promise((resolve) => (release = resolve)));
    return release;
  }
  requestsTo(name: string): Received[] {
    return this.received.filter(({ method, path }) => `${method} ${path}` === name);
  }

  async attach(context: BrowserContext) {
    await this.identity.attach(context);
    await context.route("**/api/v1/**", (route) => this.answer(context, route));
  }

  private async answer(context: BrowserContext, route: Route) {
    const request = route.request();
    const { pathname, searchParams: query, search } = new URL(request.url());
    const path = pathname.replace("/api/v1", "");
    const name = `${request.method()} ${path}`;
    const found = this.handlers.flatMap(([pattern, handler]) => {
      const match = pattern.exec(name);
      return match ? [{ handler, parts: match.slice(1).map(decodeURIComponent) }] : [];
    })[0];
    if (!found) return route.fallback();

    const key = request.headers()[idempotencyHeader.toLowerCase()];
    this.received.push({ method: request.method(), path, query, key, body: request.postDataJSON() });
    const special = this.next.get(name);
    this.next.delete(name);
    let reply: Reply;
    try {
      if (special instanceof Refusal) throw special;
      if (request.method() === "POST" && !idempotencyKeySchema.safeParse(key).success) throw new Error(`${name} needs a key`);
      reply = (key && this.repeated.get(key)) || found.handler({ context, request, query, parts: found.parts });
      if (key) this.repeated.set(key, reply);
    } catch (error) {
      reply = refusalReply(error);
    }
    // The page may have moved on while the reply was held back.
    await this.held.get(path + decodeURIComponent(search));
    if (special === "lost") return route.abort("connectionreset").catch(() => {});
    const { status, json, csv } = reply;
    if (csv !== undefined) return route.fulfill({ status, body: csv, contentType: "text/csv; charset=utf-8" }).catch(() => {});
    return route.fulfill(json === undefined ? { status } : { status, json }).catch(() => {});
  }

  /** `pattern` is a method and an address. `*` stands for one part of it. */
  protected on(pattern: string, handler: Handler) {
    this.handlers.push([new RegExp(`^${pattern.replaceAll("*", "([^/]+)")}$`), handler]);
  }

  private addPublic() {
    const list = <Item>(items: Item[], { limit, cursor }: { limit: number; cursor?: string | undefined }) => {
      const start = cursor ? Number(cursor.replace("after-", "")) : 0;
      const end = start + limit;
      return { items: items.slice(start, end), nextCursor: end < items.length ? `after-${end}` : null };
    };
    const when = <Item>(items: Item[]) => (this.hasContent ? items : []);

    this.on("GET /catalogue/options", ({ query }) => {
      const { locale } = read(localeQuerySchema, query);
      const options = examples.exampleOptions(locale);
      return ok(catalogueOptionsSchema, this.hasContent ? options : { subjects: [], tutors: [], examYears: [] });
    });
    this.on("GET /subjects", ({ query }) => {
      const { locale } = read(localeQuerySchema, query);
      const items = examples.exampleOptions(locale).subjects.map(({ key, name }) => ({ key, name }));
      return ok(subjectsResponseSchema, { items: [...items, { key: "physics", name: locale === "en" ? "Physics" : "物理" }] });
    });
    this.on("GET /courses", ({ query }) => {
      const asked = read(courseQuerySchema, query);
      const { locale, q, sort } = asked;
      // Words are found in both languages, whatever the locale.
      const other = this.courses(locale === "en" ? "zh-HK" : "en");
      const found = this.courses(locale).filter(
        (course, index) =>
          (!q || [course, other[index]!].some(({ title, summary }) => (title + summary).toLowerCase().includes(q.toLowerCase()))) &&
          (!asked.subject || course.subject.key === asked.subject) &&
          (!asked.type || course.type === asked.type) &&
          (!asked.form || course.forms.includes(asked.form)) &&
          (!asked.examYear || course.examYear === asked.examYear) &&
          (!asked.teachingLanguage || course.teachingLanguage === asked.teachingLanguage) &&
          (!asked.examLanguage || course.examLanguage === asked.examLanguage) &&
          (!asked.tutor || course.tutors.some(({ slug }) => slug === asked.tutor)) &&
          course.price.amountCents >= (asked.minCents ?? 0) &&
          course.price.amountCents <= (asked.maxCents ?? Infinity),
      );
      if (sort === "featured") {
        const chosen = this.featuredIds().flatMap((id) => found.filter((course) => course.id === id));
        return ok(coursesResponseSchema, list(chosen, asked));
      }
      const direction = { newest: 0, priceLowest: 1, priceHighest: -1 }[sort];
      if (direction) found.sort((a, b) => direction * (a.price.amountCents - b.price.amountCents));
      return ok(coursesResponseSchema, list(found, asked));
    });
    this.on("GET /courses/*", ({ query, parts: [slug] }) => {
      const course = this.detail(slug!, read(localeQuerySchema, query).locale);
      if (!course) throw new Refusal("NOT_FOUND");
      return ok(courseDetailSchema, course);
    });
    this.on("GET /courses/*/related", ({ query, parts: [slug] }) => {
      const { locale } = read(localeQuerySchema, query);
      if (!this.detail(slug!, locale)) throw new Refusal("NOT_FOUND");
      return ok(relatedCoursesResponseSchema, { items: this.courses(locale).filter((course) => course.slug !== slug).slice(0, 4) });
    });
    this.on("GET /batches", ({ query }) => {
      const asked = read(batchQuerySchema, query);
      return ok(batchesResponseSchema, list(when([examples.exampleBatch(asked.locale)]), asked));
    });
    this.on("GET /search", ({ query }) => {
      const { locale, q } = read(searchQuerySchema, query);
      const has = (text: string) => text.toLowerCase().includes(q.toLowerCase());
      const { slug, title } = examples.exampleArticle(locale);
      const { id, question } = examples.exampleFaq(locale);
      return ok(searchResponseSchema, {
        courses: this.courses(locale).filter((course) => has(course.title)).slice(0, 5),
        tutors: when([examples.exampleTutor(locale)]).filter(({ name }) => has(name)).map(({ slug, name }) => ({ slug, name })),
        articles: when([{ slug, title }]).filter((article) => has(article.title)),
        faqs: when([{ id, question }]).filter((faq) => has(faq.question)),
      });
    });
    this.on("GET /pages", ({ query }) => {
      const { locale } = read(localeQuerySchema, query);
      return ok(publicPagesResponseSchema, { items: when(this.pages(locale)).map(({ key, title }) => ({ key, title })) });
    });
    this.on("GET /pages/*", ({ query, parts: [key] }) => {
      const page = when(this.pages(read(localeQuerySchema, query).locale)).find((candidate) => candidate.key === key);
      if (!page) throw new Refusal("NOT_FOUND");
      return ok(publicPageSchema, page);
    });
    this.on("GET /articles", ({ query }) => {
      const asked = read(publicListQuerySchema, query);
      const { slug, title, summary, byline, artwork, publishedAt } = examples.exampleArticle(asked.locale);
      return ok(articlesResponseSchema, list(when([{ slug, title, summary, byline, artwork, publishedAt }]), asked));
    });
    this.on("GET /articles/*", ({ query, parts: [slug] }) => {
      const article = examples.exampleArticle(read(localeQuerySchema, query).locale);
      if (article.slug !== slug || !this.hasContent) throw new Refusal("NOT_FOUND");
      return ok(articleSchema, article);
    });
    this.on("GET /faqs", ({ query }) => {
      const asked = read(faqQuerySchema, query);
      return ok(faqsResponseSchema, list(when([examples.exampleFaq(asked.locale)]), asked));
    });
    this.on("GET /tutors", ({ query }) => {
      const asked = read(publicListQuerySchema, query);
      return ok(tutorsResponseSchema, list(when([examples.exampleTutor(asked.locale)]), asked));
    });
    this.on("GET /reviews", ({ query }) => {
      const asked = read(publicListQuerySchema, query);
      return ok(reviewsResponseSchema, list(when(this.reviews(asked.locale)), asked));
    });
  }

  private addStudent() {
    const student = (context: BrowserContext) => {
      const viewer = this.identity.readyViewer(context);
      if (!viewer) throw new Refusal("UNAUTHENTICATED");
      if (!viewer.workspaces.includes("student")) throw new Refusal("ACTION_FORBIDDEN");
    };
    this.on("GET /saved-courses", ({ context }) => {
      student(context);
      return ok(savedCoursesResponseSchema, { wishlist: [...this.saved.wishlist], waitlist: [...this.saved.waitlist] });
    });
    this.on("GET /wishlist", ({ context, query }) => {
      student(context);
      const { locale } = read(wishlistQuerySchema, query);
      const items = this.courses(locale).filter(({ id }) => this.saved.wishlist.has(id));
      return ok(wishlistResponseSchema, { items, nextCursor: null });
    });
    for (const name of ["wishlist", "waitlist"] as const) {
      this.on(`PUT /${name}/*`, ({ context, parts: [id] }) => {
        student(context);
        if (!this.courses("en").some((course) => course.id === id)) throw new Refusal("NOT_FOUND");
        this.saved[name].add(id!);
        return { status: 204 };
      });
      this.on(`DELETE /${name}/*`, ({ context, parts: [id] }) => {
        student(context);
        this.saved[name].delete(id!);
        return { status: 204 };
      });
    }
  }
}

export function read<Schema extends z.ZodType>(schema: Schema, input: URLSearchParams | unknown): z.infer<Schema> {
  const parsed = schema.safeParse(input instanceof URLSearchParams ? Object.fromEntries(input) : input);
  if (!parsed.success) throw new Refusal("VALIDATION_FAILED");
  return parsed.data;
}

export const ok = <Schema extends z.ZodType>(schema: Schema, reply: z.input<Schema>, status = 200): Reply => ({
  status,
  json: schema.parse(reply),
});
