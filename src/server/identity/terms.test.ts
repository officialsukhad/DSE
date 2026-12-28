import { afterEach, describe, expect, it, vi } from "vitest";
import { hasAccepted, isRegistrationOpen } from "./terms";

let canSend = true;
vi.mock("../messages/messages", () => ({ canSendMessages: () => canSend }));
afterEach(() => {
  vi.unstubAllEnvs();
  canSend = true;
});

const draft = "draft-2026-12-26";
const published = { terms: "2", privacy: "1" };
const secret = "made-up-secret-made-up-secret-made-up";

function startWith(settings: Record<string, string>) {
  const isLocal = settings.APP_ENV === "test";
  const database = isLocal ? "localhost" : "db.example";
  const all = {
    APP_ORIGIN: isLocal ? "http://localhost:3000" : "https://dse.example",
    DATABASE_URL: `postgres://dse_request:made-up@${database}:5432/dse`,
    AUTH_DATABASE_URL: `postgres://dse_auth:made-up@${database}:5432/dse`,
    AUTH_SECRET: secret,
    SECOND_STEP_SECRET: secret,
    VISITOR_ADDRESS_HEADER: "Visitor-Address",
    REGISTRATION_OPEN: "",
    ...settings,
  };
  for (const [name, value] of Object.entries(all)) vi.stubEnv(name, value);
}

describe("registration in production", () => {
  it.each([
    ["both published and the setting on", published, "true", true],
    ["the setting missing", published, "", false],
    ["the setting off", published, "false", false],
    ["neither published", { terms: draft, privacy: draft }, "true", false],
    ["only the terms published", { ...published, privacy: draft }, "true", false],
    ["only the privacy page published", { ...published, terms: draft }, "true", false],
  ])("with %s", (_, terms, REGISTRATION_OPEN, isOpen) => {
    startWith({ APP_ENV: "production", REGISTRATION_OPEN });
    expect(isRegistrationOpen(terms)).toBe(isOpen);
  });

  it("stays closed while no email can be sent", () => {
    canSend = false;
    startWith({ APP_ENV: "production", REGISTRATION_OPEN: "true" });
    expect(isRegistrationOpen(published)).toBe(false);
  });
});

it.each(["test", "preview", "staging"])("registration in %s needs neither", (APP_ENV) => {
  startWith({ APP_ENV });
  expect(isRegistrationOpen({ terms: draft, privacy: draft })).toBe(true);
});

it("accepting one text twice does not count as accepting both", () => {
  const consents = [{ kind: "terms", version: "2" }, { kind: "terms", version: "2" }, { kind: "privacy", version: draft }];
  expect(hasAccepted(consents, published)).toBe(false);
  expect(hasAccepted([...consents, { kind: "privacy", version: "1" }], published)).toBe(true);
});
