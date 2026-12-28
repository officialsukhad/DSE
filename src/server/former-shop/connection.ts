import "server-only";
import { readEnv } from "../env";
import type { ShopSettings } from "./shopify";

/** Null until this server is told which shop it was. Then nothing can be added. */
export const formerStore = (): string | null => readEnv(process.env).SHOPIFY_STORE ?? null;

/** Null without a key. Then only the shop's export files can be read. */
export function formerShop(): ShopSettings | null {
  const { SHOPIFY_STORE: store, SHOPIFY_CLIENT_ID: clientId, SHOPIFY_CLIENT_SECRET: clientSecret } = readEnv(process.env);
  return store && clientId && clientSecret ? { store, clientId, clientSecret } : null;
}

/** Everywhere but in production. Then nobody gets an email about it. */
export const isRehearsal = (): boolean => readEnv(process.env).APP_ENV !== "production";

/** How long an invited person has to answer. */
export const invitationDays = 30;
