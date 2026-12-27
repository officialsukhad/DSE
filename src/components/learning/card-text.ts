import type { Mistake, QuestionBlock } from "../../contracts/assessment";
import { optionLetter } from "./option-letter";

/** A side of a card holds this much. */
export const cardLength = 2000;

const textOf = (blocks: readonly QuestionBlock[] | null | undefined) => (blocks ?? []).map((block) => (block.kind === "text" ? block.text : `[${block.alt}]`)).join("\n");
const joined = (...texts: string[]) => texts.filter((text) => text.trim() !== "").join("\n\n").slice(0, cardLength).trim();

/** The question on the front and its answer on the back. The student can change both before saving. */
export function cardFromMistake({ question: { stem, part: found } }: Pick<Mistake, "question">): { front: string; back: string } {
  const { part, right, explanation } = found;
  const options = part.kind === "choice" ? part.options.map(({ id, content }, index) => ({ id, line: `${optionLetter(index)}. ${textOf(content)}` })) : [];
  const answer =
    part.kind === "choice"
      ? options.filter(({ id }) => right?.optionIds.includes(id)).map(({ line }) => line)
      : [[right?.value, part.kind === "number" && part.unit].filter(Boolean).join(" ")];
  return { front: joined(textOf(stem), textOf(part.prompt), options.map(({ line }) => line).join("\n")), back: joined(answer.join("\n"), textOf(explanation)) };
}
