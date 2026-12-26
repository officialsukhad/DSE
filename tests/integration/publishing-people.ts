import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { z } from "zod";
import {
  contentItemSchema,
  managedCourseSchema,
  type contentActions,
  type ContentDraft,
  type ContentItem,
  type ContentKind,
  type CourseAction,
  type CourseDraft,
  type ManagedCourse,
} from "../../src/contracts/publishing";
import { algebraDraft } from "../support/catalogue-examples";
import { errorOf, type Address, type Browser, type TestServer } from "./browser";
import type { staffMember } from "./staff-people";

export type Staff = Awaited<ReturnType<typeof staffMember>>;
type Options = Parameters<Browser["send"]>[2];

/** Sends a request that must succeed, and checks the reply against its shared schema. */
export async function read<Schema extends z.ZodType>(
  schema: Schema,
  browser: Browser,
  address: Address,
  body?: unknown,
  options?: Options,
): Promise<z.infer<Schema>> {
  const response = await browser.send(address, body, options);
  const reply = (await response.json()) as unknown;
  if (!response.ok) throw new Error(`${address} answered ${response.status}: ${JSON.stringify(reply)}`);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  return schema.parse(reply);
}

/** The code of a refusal, and the fields it names. */
export async function refusal(response: Response | Promise<Response>): Promise<string> {
  const { code, fields } = await errorOf(await response);
  return [code, ...(fields as { path: string; code: string }[]).map((field) => `${field.path} ${field.code}`)].join(", ");
}

/** The example course with its own address and its own modules, because those belong to one course. */
export function courseLike(slug: string, changes: Partial<CourseDraft> = {}): CourseDraft {
  return {
    ...algebraDraft,
    slug,
    tutors: [],
    modules: algebraDraft.modules.map((part) => ({
      ...part,
      id: randomUUID(),
      lessons: part.lessons.map((lesson) => ({ ...lesson, id: randomUUID() })),
    })),
    ...changes,
  };
}

export const managed = ({ browser }: Staff, id: string) => read(managedCourseSchema, browser, "GET /managed-courses/[id]", undefined, { id });

export async function save({ browser }: Staff, course: ManagedCourse, content: CourseDraft): Promise<ManagedCourse> {
  return read(managedCourseSchema, browser, "PUT /managed-courses/[id]/draft", { version: course.version, content }, { id: course.id });
}

export async function draft(owner: Staff, content: CourseDraft): Promise<ManagedCourse> {
  const { title, type, subject } = content;
  return save(owner, await read(managedCourseSchema, owner.browser, "POST /managed-courses", { title, type, subject }), content);
}

const extras = { publish: { publishAt: null }, return: { note: "Made-up comments" }, withdraw: { note: "A made-up reason" } };

export const sendAction = (
  { browser }: Staff,
  { id, version }: Pick<ManagedCourse, "id" | "version">,
  action: CourseAction,
  changes: object = {},
  options: Options = {},
) =>
  browser.send(
    "POST /managed-courses/[id]/actions",
    { action, version, ...(action in extras ? extras[action as keyof typeof extras] : {}), ...changes },
    { id, ...options },
  );

export async function act(person: Staff, course: Pick<ManagedCourse, "id" | "version">, action: CourseAction, changes: object = {}) {
  const response = await sendAction(person, course, action, changes);
  if (!response.ok) throw new Error(`${action} answered ${response.status}: ${await response.text()}`);
  return managedCourseSchema.parse(await response.json());
}

/** From an empty course to one that visitors can see, through every step. */
export async function publishCourse(owner: Staff, admin: Staff, content: CourseDraft, changes: object = {}): Promise<ManagedCourse> {
  const submitted = await act(owner, await draft(owner, content), "submit");
  return act(admin, await act(admin, submitted, "approve"), "publish", changes);
}

/** TypeScript cannot see these in the type of an item of any kind. */
type Versioned = { id: string; version: number };

export const readItem = async <Kind extends ContentKind>({ browser }: Staff, kind: Kind, id: string) =>
  (await read(contentItemSchema(kind), browser, "GET /site-content/[kind]/[id]", undefined, { parts: { kind, id } })) as ContentItem<Kind> & Versioned;

export const addItem = async <Kind extends ContentKind>({ browser }: Staff, kind: Kind, content: ContentDraft<Kind>) =>
  (await read(contentItemSchema(kind), browser, "POST /site-content/[kind]", { content }, { parts: { kind } })) as ContentItem<Kind> & Versioned;

export const saveItem = async <Kind extends ContentKind>(
  { browser }: Staff,
  kind: Kind,
  { id, version }: { id: string; version: number },
  content: ContentDraft<Kind>,
) =>
  (await read(contentItemSchema(kind), browser, "PUT /site-content/[kind]/[id]/draft", { version, content }, { parts: { kind, id } })) as ContentItem<Kind> & Versioned;

type ContentAction = (typeof contentActions)[number];

export const sendItemAction = (
  { browser }: Staff,
  kind: string,
  { id, version }: { id: string; version: number },
  action: ContentAction,
  changes: object = {},
  options: Options = {},
) =>
  browser.send(
    "POST /site-content/[kind]/[id]/actions",
    { action, version, ...(action in extras ? extras[action as keyof typeof extras] : {}), ...changes },
    { parts: { kind, id }, ...options },
  );

export async function actOnItem<Kind extends ContentKind>(
  person: Staff,
  kind: Kind,
  item: { id: string; version: number },
  action: ContentAction,
  changes: object = {},
): Promise<ContentItem<Kind> & Versioned> {
  const response = await sendItemAction(person, kind, item, action, changes);
  if (!response.ok) throw new Error(`${action} answered ${response.status}: ${await response.text()}`);
  return contentItemSchema(kind).parse(await response.json()) as ContentItem<Kind> & Versioned;
}

export const publishItem = async <Kind extends ContentKind>(person: Staff, kind: Kind, content: ContentDraft<Kind>, changes: object = {}) =>
  actOnItem(person, kind, await addItem(person, kind, content), "publish", changes);

/** The password and second step of these people were just typed, however long the tests take. */
export async function refreshProof(server: TestServer): Promise<void> {
  await server.sql("update identity.sessions set password_confirmed_at = now(), second_step_confirmed_at = now() where second_step_confirmed_at is not null");
  await server.sql("delete from identity.attempts");
}
