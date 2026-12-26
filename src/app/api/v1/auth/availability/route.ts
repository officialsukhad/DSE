import type { z } from "zod";
import type { availabilityResponseSchema } from "@/contracts/auth";
import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { currentTerms, isRecoveryOpen, isRegistrationOpen } from "@/server/identity/terms";
import { hasEmailsLeft } from "@/server/limits/emails";

/** What works on this server now, so that no page offers a form that cannot be sent. */
export const GET = apiRoute("GET /api/v1/auth/availability", async () =>
  reply({
    registration: isRegistrationOpen() && (await hasEmailsLeft("registration")),
    recovery: isRecoveryOpen(),
    phoneCodes: false,
    currentTerms,
  } satisfies z.infer<typeof availabilityResponseSchema>),
);
