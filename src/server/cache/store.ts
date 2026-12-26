import "server-only";
import { readEnv } from "../env";
import { upstash } from "./upstash";

/** Holds copies of public replies. Losing any of them changes nothing but the speed. */
export interface CacheStore {
  /** Null when there is no copy. */
  read(key: string): Promise<string | null>;
  write(key: string, copy: string, milliseconds: number): Promise<void>;
}

/** Undefined unless both Upstash settings are filled in. Everything then comes from the database. */
export function cacheStore(): CacheStore | undefined {
  const { UPSTASH_REDIS_REST_URL: address, UPSTASH_REDIS_REST_TOKEN: token } = readEnv(process.env);
  return address && token ? upstash(address, token) : undefined;
}
