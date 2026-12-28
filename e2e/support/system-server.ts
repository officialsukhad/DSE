import {
  auditQuerySchema,
  auditResponseSchema,
  integrationSchema,
  integrationsResponseSchema,
  permissionTableSchema,
  siteSettingsSchema,
  statusSchema,
  type AuditEntry,
  type Integration,
  type PermissionTable,
  type SiteSettings,
  type Status,
} from "../../src/contracts/operations";
import { emailDeliveriesQuerySchema, emailDeliveriesResponseSchema } from "../../src/contracts/requests";
import { exampleAuditEntry, exampleIntegration, exampleSettings, exampleStatus } from "../../tests/support/operations-examples";
import { AssistantServer } from "./assistant-server";
import { Refusal, type IdentityServer } from "./identity-server";
import { ok, read } from "./site-server";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = exampleAuditEntry.at;

/** What a Super admin reads and sets about the whole site. */
export class SystemServer extends AssistantServer {
  auditEntries: AuditEntry[] = [structuredClone(exampleAuditEntry), { ...structuredClone(exampleAuditEntry), id: "2", action: "staff.invited", actor: null, about: null, reason: null, changes: [] }];
  permissionTable: PermissionTable = { items: [{ permission: "refund.approve", workspaces: ["finance", "admin"] }, { permission: "course.create", workspaces: ["tutor"] }] };
  integrations: Integration[] = [structuredClone(exampleIntegration), { ...structuredClone(exampleIntegration), key: "email", state: "failing", failed: 2 }];
  siteSettings: SiteSettings = structuredClone(exampleSettings);
  status: Status = structuredClone(exampleStatus);

  constructor(identity: IdentityServer) {
    super(identity);
    this.on("GET /audit-log", ({ context, query }) => {
      this.staff(context, "audit.view");
      const { action, aboutId } = read(auditQuerySchema, query);
      return ok(auditResponseSchema, { items: this.auditEntries.filter((one) => (!action || one.action === action) && (!aboutId || one.about?.id === aboutId)), nextCursor: null });
    });
    this.on("GET /permission-table", ({ context }) => {
      this.staff(context, "role.grant");
      return ok(permissionTableSchema, this.permissionTable);
    });
    this.on("GET /integrations", ({ context }) => {
      this.staff(context, "integration.manage");
      return ok(integrationsResponseSchema, { items: this.integrations });
    });
    this.on("POST /integrations/*/check", ({ context, parts: [key] }) => {
      this.staff(context, "integration.manage");
      const found = this.integrations.find((one) => one.key === key);
      if (!found) throw new Refusal("NOT_FOUND");
      if (found.state === "failing") found.state = "working";
      return ok(integrationSchema, found);
    });
    this.on("GET /email-deliveries", ({ context, query }) => {
      this.staff(context, "integration.manage");
      const { state } = read(emailDeliveriesQuerySchema, query);
      const items = [
        { id: uuid(9201), kind: "orderPaid", state: "sent" as const, createdAt: at, sentAt: at, attempts: 1, personId: uuid(9301) },
        { id: uuid(9202), kind: "communityReply", state: "held" as const, createdAt: at, sentAt: null, attempts: 0, personId: uuid(9301) },
      ];
      return ok(emailDeliveriesResponseSchema, { items: items.filter((one) => !state || one.state === state), nextCursor: null });
    });
    this.on("GET /site-settings", ({ context }) => {
      this.staff(context, "setting.edit");
      return ok(siteSettingsSchema, this.siteSettings);
    });
    this.on("PUT /site-settings", ({ context, request }) => {
      this.staff(context, "setting.edit");
      const settings = read(siteSettingsSchema, this.body(request));
      if (settings.version !== this.siteSettings.version) throw new Refusal("CONFLICT");
      this.proven(context);
      this.siteSettings = { ...settings, version: settings.version + 1 };
      this.status.maintenance = settings.maintenance;
      return ok(siteSettingsSchema, this.siteSettings);
    });
    this.on("GET /status", () => ok(statusSchema, this.status));
  }
}
