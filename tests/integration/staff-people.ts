import { Secret, TOTP } from "otpauth";
import { confirmSecondStepSetupResponseSchema, secondStepSetupResponseSchema } from "../../src/contracts/account";
import { codeChallengeSchema } from "../../src/contracts/identity";
import type { StaffWorkspace } from "../../src/contracts/staff";
import { waitForCode } from "../support/simulated-messages";
import { Browser, codesTo, password, registerFully, registration, type TestServer } from "./browser";

export async function idOf(server: TestServer, email: string): Promise<string> {
  const [user] = await server.sql<{ id: string }>("select id from identity.users where email = $1", [email]);
  return user!.id;
}

/** Sets up the second step and gives the details again. The browser has only entered the password. */
export async function finishAsStaff(server: TestServer, browser: Browser, email: string): Promise<void> {
  const sent = await browser.send("POST /auth/email-code", { language: "en" });
  const { challengeId } = codeChallengeSchema.parse(await sent.json());
  const started = await browser.send("POST /account/second-step", { challengeId, code: codesTo(server, email).at(-1) });
  const { setupKey } = secondStepSetupResponseSchema.parse(await started.json());
  const code = new TOTP({ secret: Secret.fromBase32(setupKey) }).generate();
  const confirmed = await browser.send("POST /account/second-step/confirm", { code });
  confirmSecondStepSetupResponseSchema.parse(await confirmed.json());
  const { firstName, lastName, phone } = registration(email);
  await browser.send("PUT /account/details", { firstName, lastName, phone, confirmChanges: false });
}

/**
 * Someone with these staff workspaces and no Student one, signed in with every step done.
 * The administrator adds the access, as `staff:first-admin` does for the first one.
 */
export async function staffMember(server: TestServer, email: string, ...workspaces: StaffWorkspace[]) {
  await registerFully(server, email);
  const id = await idOf(server, email);
  await server.sql("delete from app.workspace_access where person_id = $1", [id]);
  await server.sql("insert into app.workspace_access (person_id, workspace) select $1, unnest($2::text[])", [id, workspaces]);
  await server.sql("insert into app.staff_members (person_id) values ($1)", [id]);
  const browser = new Browser();
  await browser.viewer("POST /auth/sign-in", { email, password });
  await finishAsStaff(server, browser, email);
  return { id, email, browser };
}

/** Sets a password through recovery, as an invited person does. Returns the reply to the second request. */
export async function recover(server: TestServer, email: string, newPassword = password): Promise<Response> {
  const browser = new Browser();
  const after = codesTo(server, email).length;
  const { challengeId } = codeChallengeSchema.parse(
    await (await browser.send("POST /auth/recovery", { email, language: "en" })).json(),
  );
  const code = await waitForCode(server.messages, email, { after });
  return browser.send("POST /auth/recovery/confirm", { challengeId, code, newPassword });
}
