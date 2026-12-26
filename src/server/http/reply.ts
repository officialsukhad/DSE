import "server-only";
import type { z } from "zod";
import type { viewerResponseSchema } from "../../contracts/viewer";
import type { Session } from "../identity/session";

interface Options {
  readonly status?: number;
  /** Sends the session's cookies, if it was started or renewed. */
  readonly session?: Pick<Session, "cookies"> | null;
}

/** A successful reply. Give the body's contract with `satisfies`, so that nothing extra can slip out. */
export function reply(body: object | null, { status = 200, session }: Options = {}): Response {
  const response = body ? Response.json(body, { status }) : new Response(null, { status: 204 });
  for (const cookie of session?.cookies ?? []) response.headers.append("Set-Cookie", cookie);
  return response;
}

/** The reply to every request that finishes a sign-in step. */
export function replyWithViewer(session: Session): Response {
  return reply({ viewer: session.viewer } satisfies z.infer<typeof viewerResponseSchema>, { session });
}
