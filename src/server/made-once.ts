import "server-only";

/** Makes something the first time it is asked for, and keeps it for the whole server. A failure is not kept. */
export function madeOnce<Made>(create: () => Made): () => Made {
  let kept: { readonly value: Made } | undefined;
  return () => (kept ??= { value: create() }).value;
}
