/**
 * Shows whether the time of a refused sign-in reveals who has an account.
 * `pnpm run timing:sign-in <address> <email>`, with the email of a made-up account on that server.
 * It signs in with wrong passwords only. Attempt limits will stop it, so run it where they are off.
 */
const [address, email] = process.argv.slice(2);
const url = URL.parse(address ?? "");
if (!url || url.origin !== address || !email) {
  console.error("Use: pnpm run timing:sign-in http://localhost:3000 made-up@example.invalid");
  process.exit(1);
}

/** The time that this share of attempts took, or less. */
const percentile = (values: number[], share: number) =>
  Math.round(values.toSorted((a, b) => a - b)[Math.ceil((values.length * share) / 100) - 1]!);

const rounds = 40;
const times: Record<string, number[]> = { "Has an account": [], "Has none": [] };

async function attempt(typed: string): Promise<number> {
  const started = performance.now();
  const response = await fetch(`${address}/api/v1/auth/sign-in`, {
    method: "POST",
    headers: { Origin: address!, "Content-Type": "application/json" },
    body: JSON.stringify({ email: typed, password: "a wrong made-up password" }),
  });
  await response.arrayBuffer();
  if (response.status !== 401) throw new Error(`Expected a refusal, but the server answered ${response.status}`);
  return performance.now() - started;
}

await attempt(email); // The first request also starts the server's connections.
for (let round = 0; round < rounds; round++) {
  // Taking turns spreads any slow moment over both.
  times["Has an account"]!.push(await attempt(email));
  times["Has none"]!.push(await attempt(`nobody-${round}@example.invalid`));
}

const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
console.log(isLocal ? "This computer. Not evidence about the hosted site." : `Hosted: ${url.host}`);
for (const [who, values] of Object.entries(times)) {
  console.log(`${who}: median ${percentile(values, 50)} ms, 95th percentile ${percentile(values, 95)} ms`);
}

// Makes this file a module, so that it can wait at the top level.
export {};
