import { parentContactRequestSchema } from "@/contracts/account";
import { apiRoute } from "@/server/http/api-route";
import { readBody } from "@/server/http/read-body";
import { reply } from "@/server/http/reply";
import { removeParentContact, saveParentContact } from "@/server/identity/account";

/** A detail on the student's account. It gives the parent no access. */
export const PUT = apiRoute("PUT /api/v1/account/parent-contact", async (request) => {
  const { contact, session } = await saveParentContact(request, await readBody(request, parentContactRequestSchema));
  return reply(contact, { session });
});

export const DELETE = apiRoute("DELETE /api/v1/account/parent-contact", async (request) =>
  reply(null, { session: await removeParentContact(request) }),
);
