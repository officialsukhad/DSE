import "server-only";
import type { Upload } from "../../contracts/materials";
import { readEnv } from "../env";
import { localStorage } from "./local-storage";
import { r2Storage } from "./r2-storage";

/** Where bytes are kept. Never a name that a person typed. `incoming` holds what nobody has checked yet, and `copies` what people asked for about themselves. */
export type Place = `${"incoming" | "kept" | "videos" | "copies"}/${string}`;

/** The first and the last byte, both included. */
export interface ByteRange {
  readonly from: number;
  readonly to: number;
}

/** The private storage of files, behind one small interface. Never call it inside a database transaction. */
export interface FileStorage {
  /** One address that takes one `PUT` of exactly this type and size, for a limited time. */
  uploadTo(place: Place, file: { readonly type: string; readonly bytes: number }): Extract<Upload, { kind: "put" }>;
  /** Null if nothing is there. */
  sizeOf(place: Place): Promise<number | null>;
  copy(from: Place, to: Place): Promise<void>;
  write(place: Place, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<void>;
  /** All of it, or a part. Throws if nothing is there. */
  read(place: Place, range?: ByteRange): Promise<ReadableStream<Uint8Array>>;
  /** Removing what is not there succeeds. */
  remove(place: Place): Promise<void>;
}

/** How long an address for sending a file works. Storage looks at the time only when the sending starts. */
export const uploadSeconds = 60 * 60;

/** The storage this server uses: Cloudflare R2, or a folder on this computer. Null if neither is set. */
export function fileStorage(): FileStorage | null {
  const { APP_ORIGIN, LOCAL_FILES_DIR, R2_ACCESS_KEY_ID, R2_BUCKET, R2_ENDPOINT, R2_SECRET_ACCESS_KEY } = readEnv(process.env);
  if (R2_ENDPOINT && R2_BUCKET && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY) {
    return r2Storage({ endpoint: R2_ENDPOINT, bucket: R2_BUCKET, keyId: R2_ACCESS_KEY_ID, secret: R2_SECRET_ACCESS_KEY });
  }
  return LOCAL_FILES_DIR ? localStorage(LOCAL_FILES_DIR, APP_ORIGIN) : null;
}

export async function readAll(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}
