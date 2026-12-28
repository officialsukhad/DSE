import "server-only";
import type { z } from "zod";
import type { ManagedVideo, Player, transcriptSchema, Upload } from "../../contracts/materials";
import { guardedCompany } from "../companies/guarded";
import { isLocalEnvironment, readEnv } from "../env";
import { bunnyStream } from "./bunny";
import { simulatedVideos } from "./simulated";

export type Cue = z.infer<typeof transcriptSchema>["cues"][number];
export type VideoLanguage = ManagedVideo["captions"][number];

/** What the company says about one video. Our server believes nothing else. */
export type VideoReport =
  | { readonly state: "waiting" | "processing" | "failed"; readonly seconds: null }
  | { readonly state: "ready"; readonly seconds: number };

/**
 * The video company, behind one small interface. It learns our own identifiers and nothing about a course or a person.
 * Never call it inside a database transaction. Anything it throws means that nobody knows, so ask again later.
 */
export interface VideoCompany {
  /** Saved with each video. */
  readonly name: string;
  /** Makes an empty video and returns the company's name for it. */
  create(videoId: string): Promise<string>;
  /** Where the browser sends the file, straight to the company. */
  uploadTo(video: { readonly videoId: string; readonly reference: string; readonly type: string }): Upload;
  /** Null if the company does not know it. */
  find(reference: string): Promise<VideoReport | null>;
  /** Removing what is not there succeeds. */
  remove(reference: string): Promise<void>;
  /** An address that plays one video until a time. */
  player(reference: string, endsAt: Date): Player;
  /** Replaces the captions in one language. Null removes them. */
  setCaptions(reference: string, language: VideoLanguage, cues: readonly Cue[] | null): Promise<void>;
  /**
   * Checks the signature over the exact bytes first, then says which video a message is about. What else it says is not
   * used: the server asks the company. Throws `ACTION_FORBIDDEN` for a message that is not from the company.
   */
  readMessage(headers: Headers, body: Buffer): string | null;
}

/** The company this server uses, or null. Without the real one, only a site on this computer has the made-up one. */
export function videoCompany(): VideoCompany | null {
  const { APP_ENV, BUNNY_API_KEY, BUNNY_LIBRARY_ID, BUNNY_READ_KEY, BUNNY_TOKEN_KEY, LOCAL_FILES_DIR } = readEnv(process.env);
  if (BUNNY_API_KEY && BUNNY_LIBRARY_ID && BUNNY_READ_KEY && BUNNY_TOKEN_KEY) {
    const company = bunnyStream({ libraryId: BUNNY_LIBRARY_ID, apiKey: BUNNY_API_KEY, readKey: BUNNY_READ_KEY, tokenKey: BUNNY_TOKEN_KEY });
    return guardedCompany("videos", 25_000, company, ["create", "find", "remove", "setCaptions"]);
  }
  return LOCAL_FILES_DIR && isLocalEnvironment(APP_ENV) ? simulatedVideos() : null;
}
