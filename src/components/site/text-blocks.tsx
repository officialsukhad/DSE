import Link from "next/link";
import type { TextBlock } from "../../contracts/catalogue";
import styles from "./text-blocks.module.css";

type TextBlocksProps = {
  blocks: readonly TextBlock[];
  /** The level under the heading that this text belongs to. */
  level: 2 | 3 | 4;
};

/** Text that staff wrote. It is only ever text, so nothing in it can run. */
export function TextBlocks({ blocks, level }: TextBlocksProps) {
  const Heading = `h${level}` as const;
  return (
    <div className={styles.text}>
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "heading":
            return <Heading key={index}>{block.text}</Heading>;
          case "paragraph":
            return <p key={index}>{block.text}</p>;
          case "list":
            return (
              <ul key={index}>
                {block.items.map((item, position) => (
                  <li key={position}>{item}</li>
                ))}
              </ul>
            );
          case "link":
            return (
              <p key={index}>
                {block.href.startsWith("/") ? (
                  <Link href={block.href}>{block.text}</Link>
                ) : (
                  <a href={block.href} rel="noopener noreferrer">
                    {block.text}
                  </a>
                )}
              </p>
            );
        }
      })}
    </div>
  );
}
