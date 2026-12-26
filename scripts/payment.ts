/** Says what the made-up payment service answers, on your own computer: `pnpm run payment:simulate "<address>" paid`. */
import { messageAbout, sendPaymentMessage, simulatedStates } from "../tests/support/simulated-payments.ts";

const [address, typed] = process.argv.slice(2);
const { APP_ORIGIN, AUTH_SECRET } = process.env;
const state = simulatedStates.find((known) => known === typed);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!address || !state) fail(`Give the address of the payment page, then one of ${simulatedStates.join(", ")}.`);
if (!APP_ORIGIN || !AUTH_SECRET) fail("APP_ORIGIN or AUTH_SECRET is missing. See .env.example.");
if (new URL(APP_ORIGIN).hostname !== "localhost") fail("This only works on your own computer.");
const { status } = await sendPaymentMessage(APP_ORIGIN, AUTH_SECRET, messageAbout(address, state));
console.log(status === 200 ? `The server was told that the payment is ${state}.` : `The server refused it with ${status}.`);
process.exitCode = status === 200 ? 0 : 1;
