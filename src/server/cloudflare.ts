import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

/** The current request on Cloudflare. Undefined everywhere else, such as `pnpm run dev` and `pnpm run start`. */
export function cloudflareRequest() {
  return navigator.userAgent === "Cloudflare-Workers" ? getCloudflareContext().ctx : undefined;
}

/**
 * Makes something once and keeps it: for the whole server on Node, and for one request on Cloudflare.
 * Cloudflare closes a request's connections when it ends, and stops one request from using another's.
 * Use this for anything that holds a connection.
 */
export function keptWhileSafe<Kept>(create: () => Kept): () => Kept {
  const server = {};
  const kept = new WeakMap<object, { value: Kept }>();
  return () => {
    const owner = cloudflareRequest() ?? server;
    const found = kept.get(owner) ?? { value: create() };
    kept.set(owner, found);
    return found.value;
  };
}
