import { pageQuerySchema } from "@/contracts/api";
import { createBoardRequestSchema, type ManagedBoard, type managedBoardsResponseSchema } from "@/contracts/community";
import { createBoard, listManagedBoards } from "@/server/community/moderation";
import { apiRoute } from "@/server/http/api-route";
import { readBody, readIdempotencyKey, readQuery } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { requirePermission } from "@/server/identity/session";
import type { z } from "zod";

export const GET = apiRoute("GET /api/v1/managed-boards", async (request) => {
  const session = await requirePermission(request, "community.manage");
  const query = readQuery(request, pageQuerySchema);
  return reply((await listManagedBoards(session, query)) satisfies z.infer<typeof managedBoardsResponseSchema>, { session });
});

export const POST = apiRoute("POST /api/v1/managed-boards", async (request) => {
  const session = await requirePermission(request, "community.manage");
  const key = readIdempotencyKey(request);
  const body = await readBody(request, createBoardRequestSchema);
  return reply((await createBoard(session, body, key)) satisfies ManagedBoard, { status: 201, session });
});
