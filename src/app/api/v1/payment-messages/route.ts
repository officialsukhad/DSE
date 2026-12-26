import { apiRoute } from "@/server/http/api-route";
import { reply } from "@/server/http/reply";
import { receiveMessage } from "@/server/payments/records";

/**
 * Where the payment company tells our server what happened. It sends no `Origin`, so its signature takes the place of
 * that check. Any answer but 200 makes it send the message again.
 */
export const POST = apiRoute(
  "POST /api/v1/payment-messages",
  async (request) => {
    await receiveMessage(request);
    return reply({ received: true });
  },
  { isSigned: true },
);
