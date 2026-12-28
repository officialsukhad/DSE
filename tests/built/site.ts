import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import type { TestDatabase } from "../integration/test-database";

/** The built site, as its own process. Several can share one database, as they would online. */
export interface Site {
  readonly address: string;
  /** Everything that it logged. */
  output(): string;
  stop(): Promise<void>;
}

/** The logins that a server has. The administrator's is never one of them. */
export const loginsOf = ({ runtime, signIn, payments, jobs }: TestDatabase) => ({
  DATABASE_URL: runtime.href, AUTH_DATABASE_URL: signIn.href, PAYMENTS_DATABASE_URL: payments.href, JOBS_DATABASE_URL: jobs.href,
});

/** `APP_ORIGIN` can be another address, for several servers that stand in for one. */
export async function startSite(port: number, settings: Record<string, string>, { waitFor = "/api/v1/health" } = {}): Promise<Site> {
  if (!existsSync(".next/BUILD_ID")) throw new Error("No build found. Run `pnpm run build` first.");
  const address = `http://localhost:${port}`;
  let output = "";
  // Without a shell in between, so that stopping it works on Windows too.
  const server: ChildProcess = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(port)], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_ENV: "test",
      APP_ORIGIN: address,
      AUTH_SECRET: "made-up-secret-for-tests-made-up-secret",
      SECOND_STEP_SECRET: "made-up-second-step-secret-for-tests",
      ...settings,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [server.stdout, server.stderr]) stream?.on("data", (chunk) => (output += String(chunk)));
  const site: Site = {
    address,
    output: () => output,
    async stop() {
      if (server.exitCode !== null) return;
      const ended = new Promise((resolve) => server.once("exit", resolve));
      server.kill();
      await ended;
    },
  };
  for (let tries = 0; tries < 300 && server.exitCode === null; tries++) {
    if (await fetch(`${address}${waitFor}`).then(({ ok }) => ok, () => false)) return site;
    await wait(100);
  }
  await site.stop();
  throw new Error(`The server did not start:\n${output}`);
}
