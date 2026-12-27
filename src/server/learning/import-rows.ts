import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  bankPartSchema, decimalSchema, difficulties, importColumns, maximumImportRows, questionBlockSchema, questionContentSchema, rightsKinds,
  type BankPart, type importProblems, type QuestionContent, type QuestionImport,
} from "../../contracts/assessment";
import { daySchema } from "../../contracts/learning";
import { locales, type Locale } from "../../i18n/locales";
import { readCsv } from "./csv";

/** What a CSV of questions means. It saves nothing. */
type Column = (typeof importColumns)[number];
/** At the end, and either may be missing: a picture, and the day of the daily game that the question is for. */
const moreColumns = ["media_id", "schedule_date"] as const;
type Problem = QuestionImport["problems"][number];
type ProblemKind = (typeof importProblems)[number];

export interface ImportedQuestion {
  readonly id: string;
  readonly externalIds: string[];
  /** Finished when it is saved. Otherwise it is a draft. */
  readonly isReady: boolean;
  readonly content: QuestionContent;
  readonly plannedFor: string | null;
}

export interface CheckedRows {
  readonly questions: ImportedQuestion[];
  readonly problems: Problem[];
  readonly counts: QuestionImport["counts"];
}

/** What is already there, from the database. */
export interface Known {
  readonly subjects: ReadonlySet<string>;
  /** Of the tutor's earlier imports. */
  readonly externalIds: ReadonlySet<string>;
  /** Of the pictures that the file names, those that the tutor sent. */
  readonly pictures: ReadonlySet<string>;
}

type Cells = Readonly<Record<Column | (typeof moreColumns)[number], string>>;
export interface ImportRow {
  readonly line: number;
  /** Null when the row has too many or too few cells. */
  readonly cells: Cells | null;
}

/** Null if the file is not a CSV with these columns, is empty, or has too many rows. */
export function readRows(bytes: Uint8Array): ImportRow[] | null {
  const [header, ...rows] = readCsv(bytes) ?? [];
  const names = header?.cells.map((cell) => cell.trim());
  const columns = [...importColumns, ...moreColumns.filter((name) => names?.includes(name))];
  if (names?.join() !== columns.join()) return null;
  if (rows.length === 0 || rows.length > maximumImportRows) return null;
  const empty = { media_id: "", schedule_date: "" };
  return rows.map(({ line, cells }) => ({
    line,
    cells: cells.length === columns.length ? ({ ...empty, ...Object.fromEntries(columns.map((name, place) => [name, cells[place]!.trim()])) } as Cells) : null,
  }));
}

/** A picture, and what it shows, because every picture needs a description: `<id of the file>: <description>`. */
const picturePattern = /^([0-9a-f]{8}-[0-9a-f-]{27})\s*:\s*(.+)$/is;
export const picturesIn = (rows: readonly ImportRow[]): string[] => rows.flatMap(({ cells }) => picturePattern.exec(cells?.media_id ?? "")?.[1]?.toLowerCase() ?? []);

/** A question in one language, before it finds its other one. */
interface OneLanguage {
  readonly line: number;
  readonly externalId: string;
  readonly group: string;
  readonly locale: Locale;
  readonly isReady: boolean;
  readonly content: QuestionContent;
  readonly plannedFor: string | null;
}

const needed = ["external_id", "domain", "subject", "locale", "type", "prompt", "answer_json", "difficulty", "source_rights", "status"] as const;
const marks = z.int().min(1).max(100).default(1);
const optionTexts = z.array(z.string().trim().min(1)).min(2).max(8);
const answers = {
  choice: z.strictObject({ correct: z.array(z.int().min(1)).min(1), marks }),
  number: z.strictObject({ value: decimalSchema, tolerance: decimalSchema.refine((value) => !value.startsWith("-")).default("0"), unit: z.string().default(""), marks }),
  written: z.strictObject({ guide: z.string().trim().min(1), marks }),
};

const inOne = <Content>(locale: Locale, content: Content) => ({ en: locale === "en" ? content : null, "zh-HK": locale === "en" ? null : content });
const block = (text: string) => ({ kind: "text" as const, text });

/** Something wrong with one cell. */
class Refused extends Error {
  constructor(
    readonly column: Column | null,
    readonly problem: ProblemKind,
  ) {
    super(problem);
  }
}

function parseJson(cells: Cells, column: "options_json" | "answer_json"): unknown {
  try {
    return JSON.parse(cells[column]);
  } catch {
    throw new Refused(column, "badJson");
  }
}

/** The value, if the schema takes it. */
function take<Schema extends z.ZodType>(schema: Schema, value: unknown, column: Column, problem: ProblemKind = "badValue"): z.infer<Schema> {
  const result = schema.safeParse(value);
  if (!result.success) throw new Refused(column, problem);
  return result.data;
}

const toBlocks = (text: string, column: Column) => (text ? [take(questionBlockSchema, block(text), column)] : []);

function toPart(cells: Cells, locale: Locale): BankPart {
  const type = take(z.enum(["choice", "number", "written"]), cells.type, "type");
  const answer = parseJson(cells, "answer_json");
  const explanation = toBlocks(cells.explanation, "explanation");
  const shape = {
    id: randomUUID(),
    prompt: inOne(locale, toBlocks(cells.prompt, "prompt")),
    explanation: explanation.length > 0 ? inOne(locale, explanation) : { en: null, "zh-HK": null },
  };
  switch (type) {
    case "choice": {
      if (!cells.options_json) throw new Refused("options_json", "missingValue");
      const texts = take(optionTexts, parseJson(cells, "options_json"), "options_json");
      const { correct, marks: given } = take(answers.choice, answer, "answer_json", "badAnswer");
      if (new Set(correct).size < correct.length || correct.some((place) => place > texts.length)) throw new Refused("answer_json", "badAnswer");
      const options = texts.map((text) => ({ id: randomUUID(), content: inOne(locale, toBlocks(text, "options_json")) }));
      return { ...shape, kind: type, marks: given, options, correctIds: correct.map((place) => options[place - 1]!.id) };
    }
    case "number": {
      const { value, tolerance, unit, marks: given } = take(answers.number, answer, "answer_json", "badAnswer");
      return take(bankPartSchema, { ...shape, kind: type, marks: given, answer: value, tolerance, unit }, "answer_json", "badAnswer");
    }
    case "written": {
      const { guide, marks: given } = take(answers.written, answer, "answer_json", "badAnswer");
      return { ...shape, kind: type, marks: given, guide: inOne(locale, toBlocks(guide, "answer_json")), canAttach: false };
    }
  }
}

/** The contract has no name for these two columns, so a problem in one of them is a problem of the row. */
function toPicture({ media_id: typed }: Cells, pictures: ReadonlySet<string>) {
  if (!typed) return [];
  const [, fileId, alt] = picturePattern.exec(typed) ?? [];
  if (!fileId || !pictures.has(fileId.toLowerCase())) throw new Refused(null, "badValue");
  const picture = questionBlockSchema.safeParse({ kind: "picture", fileId: fileId.toLowerCase(), alt });
  if (!picture.success) throw new Refused(null, "badValue");
  return [picture.data];
}
function toDay({ schedule_date: typed }: Cells): string | null {
  if (typed && !daySchema.safeParse(typed).success) throw new Refused(null, "badValue");
  return typed || null;
}

function toQuestion({ line, cells }: ImportRow, { subjects, pictures }: Known): OneLanguage {
  if (!cells) throw new Refused(null, "badValue");
  const missing = needed.find((column) => !cells[column]);
  if (missing) throw new Refused(missing, missing === "source_rights" ? "noRights" : "missingValue");
  if (cells.external_id.length > 200) throw new Refused("external_id", "badValue");
  if (!subjects.has(cells.subject)) throw new Refused("subject", "unknownSubject");
  const locale = take(z.enum(locales), cells.locale, "locale");
  const status = take(z.enum(["draft", "ready"]), cells.status, "status");
  const [, kind, note = ""] = /^(\w+)\s*(?::\s*(.*))?$/s.exec(cells.source_rights) ?? [];
  const rights = take(questionContentSchema.shape.rights, { kind, note }, "source_rights", "noRights");
  if (rights.kind !== rightsKinds[0] && !rights.note) throw new Refused("source_rights", "noRights");
  const picture = toPicture(cells, pictures);
  return {
    line,
    plannedFor: toDay(cells),
    externalId: cells.external_id,
    group: cells.translation_group,
    locale,
    isReady: status === "ready",
    content: {
      subject: cells.subject,
      topic: take(questionContentSchema.shape.topic, cells.domain, "domain"),
      difficulty: take(z.enum(difficulties), cells.difficulty, "difficulty"),
      paper: null,
      rights,
      stem: picture.length > 0 ? inOne(locale, picture) : { en: null, "zh-HK": null },
      parts: [toPart(cells, locale)],
    },
  };
}

const together = <Content>(one: { en: Content | null; "zh-HK": Content | null }, other: { en: Content | null; "zh-HK": Content | null }) => ({
  en: one.en ?? other.en,
  "zh-HK": one["zh-HK"] ?? other["zh-HK"],
});

/** Two rows as one question. Null if they differ in anything but their words. */
function pair(one: OneLanguage, other: OneLanguage): QuestionContent | null {
  const [part, second] = [one.content.parts[0]!, other.content.parts[0]!];
  const common = ({ content, isReady, plannedFor }: OneLanguage) => {
    const [{ kind, marks: given, explanation, ...rest }] = content.parts as [BankPart];
    const hasExplanation = (explanation.en ?? explanation["zh-HK"]) !== null;
    const answer =
      "options" in rest ? [rest.options.length, ...rest.correctIds.map((id) => rest.options.findIndex((option) => option.id === id)).sort()]
      : "answer" in rest ? [Number(rest.answer), Number(rest.tolerance), rest.unit]
      : [];
    return JSON.stringify([plannedFor, content.stem.en === content.stem["zh-HK"], content.subject, content.topic, content.difficulty, content.rights, isReady, kind, given, hasExplanation, answer]);
  };
  if (one.locale === other.locale || common(one) !== common(other)) return null;
  const shape = { prompt: together(part.prompt, second.prompt), explanation: together(part.explanation, second.explanation) };
  const joined =
    part.kind === "choice" && second.kind === "choice" ? { ...part, ...shape, options: part.options.map(({ id, content }, place) => ({ id, content: together(content, second.options[place]!.content) })) }
    : part.kind === "written" && second.kind === "written" ? { ...part, ...shape, guide: together(part.guide, second.guide) }
    : { ...part, ...shape };
  return { ...one.content, stem: together(one.content.stem, other.content.stem), parts: [joined] };
}

const formula = /^[=+\-@]/;

/** Every row is valid, a duplicate, or rejected. A valid one can have a warning too. */
export function checkRows(rows: readonly ImportRow[], known: Known): CheckedRows {
  const problems: Problem[] = [];
  const rejected = new Set<number>();
  const duplicates = new Set<number>();
  const warned = new Set<number>();
  const reject = (line: number, column: Column | null, problem: ProblemKind) => {
    rejected.add(line);
    problems.push({ line, column, problem, isWarning: false });
  };
  const seen = new Set<string>();
  const good: OneLanguage[] = [];
  for (const row of rows) {
    const externalId = row.cells?.external_id;
    if (externalId && seen.has(externalId)) reject(row.line, "external_id", "repeatedInFile");
    else if (externalId && known.externalIds.has(externalId)) {
      duplicates.add(row.line);
      problems.push({ line: row.line, column: "external_id", problem: "alreadyImported", isWarning: true });
    } else {
      try {
        good.push(toQuestion(row, known));
        const column = importColumns.find((name) => formula.test(row.cells![name]));
        if (column) {
          warned.add(row.line);
          problems.push({ line: row.line, column, problem: "looksLikeFormula", isWarning: true });
        }
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        reject(row.line, error.column, error.problem);
      }
    }
    if (externalId) seen.add(externalId);
  }
  const groups = Map.groupBy(good, ({ group, line }) => group || line);
  // Those that were saved before or rejected belong to a group too. Then its other row cannot become a question by itself.
  const sizes = Map.groupBy(rows, ({ cells, line }) => cells?.translation_group || line);
  const questions: ImportedQuestion[] = [];
  for (const [group, members] of groups) {
    const [one, other] = members;
    const content = members.length < sizes.get(group)!.length || members.length > 2 ? null : other ? pair(one!, other) : one!.content;
    if (content) questions.push({ id: randomUUID(), externalIds: members.map(({ externalId }) => externalId), isReady: one!.isReady, content, plannedFor: one!.plannedFor });
    else for (const { line } of members) reject(line, "translation_group", "pairMismatch");
  }
  return {
    questions,
    problems: problems.sort((one, other) => one.line - other.line).slice(0, 500),
    counts: { valid: rows.length - duplicates.size - rejected.size, duplicate: duplicates.size, warning: warned.size, rejected: rejected.size },
  };
}
