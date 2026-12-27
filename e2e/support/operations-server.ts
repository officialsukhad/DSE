import { pageQuerySchema } from "../../src/contracts/api";
import { failedEmailsResponseSchema, retryEmailRequestSchema, type FailedEmail } from "../../src/contracts/commerce-staff";
import { exampleFailedEmail } from "../../tests/support/commerce-examples";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";
import { OffersServer } from "./offers-server";

/**
 * Answers the requests of S08 to S13 as docs/contracts/s08-s13-operations.md says, for what a real server cannot be told to do.
 * It checks every request and reply with the shared schemas. It proves what the pages do, and nothing about the real server.
 */
export class OperationsServer extends OffersServer {
  failedEmails: FailedEmail[] = [exampleFailedEmail];

  constructor(identity: IdentityServer) {
    super(identity);
    this.addFailedEmails();
  }

  private addFailedEmails() {
    this.on("GET /failed-emails", ({ context, query }) => {
      this.staff(context, "integration.manage");
      read(pageQuerySchema, query);
      return ok(failedEmailsResponseSchema, { items: this.failedEmails, nextCursor: null });
    });
    this.on("POST /failed-emails/*/retry", ({ context, request, parts: [id] }) => {
      this.staff(context, "integration.manage");
      read(retryEmailRequestSchema, this.body(request));
      if (!this.failedEmails.some((email) => email.id === id)) throw new Refusal("NOT_FOUND");
      this.proven(context);
      this.failedEmails = this.failedEmails.filter((email) => email.id !== id);
      return { status: 204 };
    });
  }
}
