import type { TextBlock } from "../../contracts/catalogue";

/** Longer text is typed in one box, a line for each piece. The marks are explained under the box. */

const link = /^\[(.+)\]\((\S*)\)$/;
const item = /^[-*•]\s+(.+)$/;
const heading = /^#+\s+(.+)$/;

export function blocksOf(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  let list: string[] | null = null;
  for (const line of text.split(/\r?\n/).map((line) => line.replaceAll("\t", " ").trim())) {
    const listed = item.exec(line)?.[1];
    if (listed) {
      if (!list) blocks.push({ kind: "list", items: (list = []) });
      list.push(listed);
      continue;
    }
    list = null;
    if (!line) continue;
    const [, words, href] = link.exec(line) ?? [];
    const title = heading.exec(line)?.[1];
    if (words && href !== undefined) blocks.push({ kind: "link", text: words, href });
    else if (title) blocks.push({ kind: "heading", text: title });
    else blocks.push({ kind: "paragraph", text: line });
  }
  return blocks;
}

export const textOf = (blocks: readonly TextBlock[]): string =>
  blocks
    .map((block) => {
      switch (block.kind) {
        case "heading":
          return `# ${block.text}`;
        case "list":
          return block.items.map((item) => `- ${item}`).join("\n");
        case "link":
          return `[${block.text}](${block.href})`;
        case "paragraph":
          return block.text;
      }
    })
    .join("\n\n");
