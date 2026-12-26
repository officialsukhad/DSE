import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

/** The current request on Cloudflare. Undefined everywhere else, such as `pnpm run dev` and `pnpm run start`. */
export function cloudflareRequest() {
  return navigator.userAgent === "Cloudflare-Workers" ? getCloudflareContext().ctx : undefined;
}
