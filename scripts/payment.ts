/**
 * Says what the made-up payment service answers, on your own computer:
 * `pnpm run payment:simulate "<address of the payment page>" paid`, or
 * `pnpm run payment:simulate refund <refund id> <cents> succeeded`.
 */
import { messageAbout, messageAboutRefund, sendPaymentMessage, simulatedStates, type SimulatedMessage } from "../tests/support/simulated-payments.ts";

const typed = process.argv.slice(2);
const { APP_ORIGIN, AUTH_SECRET } = process.env;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function readMessage(): SimulatedMessage {
  if (typed[0] === "refund") {
    const [, refundId = "", cents, state, number = "1"] = typed;
    if (state !== "succeeded" && state !== "failed") fail("Give: refund, its identifier, the amount in cents, then succeeded or failed.");
    return messageAboutRefund(refundId, Number(cents), state, { try: Number(number) });
  }
  const state = simulatedStates.find((known) => known === typed[1]);
  if (!typed[0] || !state) fail(`Give the address of the payment page, then one of ${simulatedStates.join(", ")}.`);
  return messageAbout(typed[0], state);
}

const message = readMessage();
if (!APP_ORIGIN || !AUTH_SECRET) fail("APP_ORIGIN or AUTH_SECRET is missing. See .env.example.");
if (new URL(APP_ORIGIN).hostname !== "localhost") fail("This only works on your own computer.");
const { status } = await sendPaymentMessage(APP_ORIGIN, AUTH_SECRET, message);
console.log(status === 200 ? "The server was told." : `The server refused it with ${status}.`);
process.exitCode = status === 200 ? 0 : 1;
