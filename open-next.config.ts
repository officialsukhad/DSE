import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

/** Pages built in advance are stored with the site's files. A page that refreshes itself later needs another cache. */
export default defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache });
