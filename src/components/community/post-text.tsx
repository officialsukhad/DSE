import commerce from "../commerce/commerce.module.css";

type Piece = { text: string; href?: string };

/** Splits text at its https addresses. A full stop or bracket after an address belongs to the sentence. */
export function piecesOfPost(text: string): Piece[] {
  const pieces: Piece[] = [];
  let from = 0;
  for (const match of text.matchAll(/https:\/\/[^\s<>"'「」，。、；！？（）]+/g)) {
    const address = match[0].replace(/[.,;:!?)\]}]+$/, "");
    let href: string;
    try {
      const url = new URL(address);
      // An address with a name before the site can look like another site.
      if (url.username || url.password || !url.hostname.includes(".")) continue;
      href = url.href;
    } catch {
      continue;
    }
    if (match.index > from) pieces.push({ text: text.slice(from, match.index) });
    pieces.push({ text: address, href });
    from = match.index + address.length;
  }
  if (from < text.length) pieces.push({ text: text.slice(from) });
  return pieces;
}

/** What someone wrote. It is only ever text: nothing in it becomes HTML, a picture or a preview. */
export function PostText({ text }: { text: string }) {
  return (
    <p className={commerce.words}>
      {piecesOfPost(text).map(({ text: words, href }, index) =>
        href ? (
          <a key={index} href={href} rel="nofollow ugc noopener" target="_blank">
            {words}
          </a>
        ) : (
          <span key={index}>{words}</span>
        ),
      )}
    </p>
  );
}
