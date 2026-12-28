import { withClient } from "../../scripts/db/bootstrap";
import type { TestDatabase } from "../integration/test-database";
import type { startEncryptedDatabase } from "./encrypted-database";
import { loginsOf } from "./site";

/** Moves the launch as the owner of the database, because nobody else can without its checks and agreements. */
export async function setStage({ migration }: TestDatabase, stage: string, isPaused = false) {
  await withClient(migration, async (client) => {
    // Only a site that is still being built may have no course to try. That rule is tested elsewhere.
    await client.query("alter table app.launch drop constraint if exists launch_check2, drop constraint if exists launch_check1, drop constraint if exists launch_check");
    await client.query("update app.launch set stage = $1, is_paused = $2", [stage, isPaused]);
  });
}

/** The settings of a site that is online. Such a site refuses anything less. */
export function onlineSettings(environment: "staging" | "production", database: TestDatabase, door: Awaited<ReturnType<typeof startEncryptedDatabase>>) {
  const logins = Object.entries(loginsOf(database)).map(([name, url]) => [name, door.through(new URL(url))]);
  return { ...Object.fromEntries(logins), APP_ENV: environment, APP_ORIGIN: "https://dse.example.invalid", VISITOR_ADDRESS_HEADER: "Visitor-Address", SIMULATED_MESSAGES_DIR: "", LOCAL_FILES_DIR: "" } as Record<string, string>;
}
