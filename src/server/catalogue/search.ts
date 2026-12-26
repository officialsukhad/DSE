import "server-only";
import { sql } from "kysely";
import type { SearchResponse } from "../../contracts/catalogue";
import type { Locale } from "../../i18n/locales";
import { asVisitor } from "../database/access";
import { summaryColumns, toSummary, type Reader, type SummaryRow } from "./course-summary";
import { matchesWords, wordsOf } from "./courses";

const most = 5;

/** A few public courses, tutors, articles and FAQs with every word that was typed, in either language. */
export function search(typed: string, locale: Locale): Promise<SearchResponse> {
  const words = wordsOf(typed);
  return asVisitor(async (database) => {
    const { rows } = await sql<SummaryRow>`
      select ${summaryColumns(locale)} from app.public_courses c
      where ${matchesWords(words)}
      order by c.first_public_at desc, c.id desc
      limit ${most}
    `.execute(database);
    return {
      courses: rows.map((row) => toSummary(row, locale)),
      tutors: await find<{ slug: string; name: string }>(database, "tutors", ["name", "headline"], words, sql`slug, content -> 'name' ->> ${locale}::text as name`),
      articles: await find<{ slug: string; title: string }>(database, "articles", ["title", "summary"], words, sql`slug, content -> 'title' ->> ${locale}::text as title`),
      faqs: await find<{ id: string; question: string }>(database, "faqs", ["question"], words, sql`id, content -> 'question' ->> ${locale}::text as question`),
    };
  });
}

/** `fields` are the names of texts in both languages. */
async function find<Row>(
  database: Reader,
  kind: "tutors" | "articles" | "faqs",
  fields: readonly string[],
  words: readonly string[],
  columns: ReturnType<typeof sql>,
): Promise<Row[]> {
  const order = kind === "articles" ? sql`first_public_at desc, id desc` : sql`sort_order, id`;
  const { rows } = await sql<Row>`
    select ${columns}
    from app.public_content
    where kind = ${kind} and not exists (
      select from unnest(${words}::text[]) word
      where not exists (
        select from unnest(${fields}::text[]) field
        where position(app.folded(word) in app.folded((content -> field ->> 'en') || ' ' || (content -> field ->> 'zh-HK'))) > 0
      )
    )
    order by ${order}
    limit ${most}
  `.execute(database);
  return rows;
}
