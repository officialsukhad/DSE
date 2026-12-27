import { editPostRequestSchema, type Post } from "@/contracts/community";
import { deletePost, deletePostQuerySchema, editPost } from "@/server/community/community";
import { apiRoute } from "@/server/http/api-route";
import { pathId } from "@/server/http/path";
import { readBody, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requireReady } from "@/server/identity/session";

export const PUT = apiRoute("PUT /api/v1/community/posts/[id]", async (request) => {
  const session = await requireReady(request);
  const body = await readBody(request, editPostRequestSchema);
  return reply((await editPost(session, pathId(request), body)) satisfies Post, { session });
});

export const DELETE = apiRoute("DELETE /api/v1/community/posts/[id]", async (request) => {
  const session = await requireReady(request);
  const query = readQuery(request, deletePostQuerySchema);
  await deletePost(session, pathId(request), query.revision);
  return reply(null, { session });
});
