import { describe, expect, it } from "vitest";
import { readLocalDatabase, targetLabel } from "../../scripts/db/settings";

const local = {
  ADMIN_DATABASE_URL: "postgres://postgres:made-up@localhost:5432/postgres",
  MIGRATION_DATABASE_URL: "postgres://dse_migrator:made-up@localhost:5432/dse",
  DATABASE_URL: "postgres://dse_request:made-up@localhost:5432/dse",
  AUTH_DATABASE_URL: "postgres://dse_auth:made-up@localhost:5432/dse",
  PAYMENTS_DATABASE_URL: "postgres://dse_payments:made-up@localhost:5432/dse",
  JOBS_DATABASE_URL: "postgres://dse_jobs:made-up@localhost:5432/dse",
};

describe("local database commands", () => {
  it("accept six logins to one local server", () => {
    expect(targetLabel(readLocalDatabase(local).migration)).toBe("localhost:5432/dse as dse_migrator");
  });

  it.each([
    ["a missing setting", { ADMIN_DATABASE_URL: undefined }],
    ["a remote server", { MIGRATION_DATABASE_URL: "postgres://dse_migrator:secret-value@db.example:5432/dse" }],
    ["a name that only starts like localhost", { ADMIN_DATABASE_URL: "postgres://a:secret-value@localhost.example/x" }],
    ["an option that changes the server", { DATABASE_URL: `${local.DATABASE_URL}?host=secret-value.example` }],
    ["the administrator as the web app's login", { DATABASE_URL: "postgres://postgres:secret-value@localhost:5432/dse" }],
    ["the web app's login for signing in", { AUTH_DATABASE_URL: "postgres://dse_request:secret-value@localhost:5432/dse" }],
    ["another database for signing in", { AUTH_DATABASE_URL: "postgres://dse_auth:secret-value@localhost:5432/other" }],
    ["the web app's login for payments", { PAYMENTS_DATABASE_URL: "postgres://dse_request:secret-value@localhost:5432/dse" }],
    ["the login for payments for jobs", { JOBS_DATABASE_URL: "postgres://dse_payments:secret-value@localhost:5432/dse" }],
    ["two different databases", { DATABASE_URL: "postgres://dse_request:secret-value@localhost:5432/other" }],
    ["two different servers", { ADMIN_DATABASE_URL: "postgres://postgres:secret-value@localhost:5433/postgres" }],
    ["a login with no password", { MIGRATION_DATABASE_URL: "postgres://dse_migrator@localhost:5432/dse" }],
  ])("refuse %s without printing the value", (_, change) => {
    const read = () => readLocalDatabase({ ...local, ...change });
    expect(read).toThrow(/DATABASE_URL|same server/);
    expect(read).not.toThrow("secret-value");
  });
});
