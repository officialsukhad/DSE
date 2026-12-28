import "server-only";
import { z } from "zod";
import { traced } from "../tracing";
import { toOrder, type ReadOrder } from "./order";

/**
 * The Shopify Admin API, only ever to read orders. It has never been tried with a real shop.
 * The version is supported until October 2027. After that the shop answers in another one, and `readPage` refuses it.
 */
const apiVersion = "2026-10";
/** One question may cost 1,000 points at most, and each of these with its product and its variant is a point. */
const ordersAtOnce = 10;
const linesAtOnce = 25;
const transactionsAtOnce = 20;

export interface ShopSettings {
  /** Such as `example.myshopify.com`. */
  readonly store: string;
  readonly clientId: string;
  readonly clientSecret: string;
}
export interface PageAsked {
  readonly cursor: string | null;
  /** Orders that were made or changed from here on, and before the other. */
  readonly from: string;
  readonly to: string;
}
type Problem = "notReached" | "busy" | "refused" | "mayWrite" | "otherVersion";

/** Without `waitSeconds`, trying again would change nothing. */
export class ShopProblem extends Error {
  constructor(
    readonly problem: Problem,
    readonly waitSeconds: number | null = null,
    options?: ErrorOptions,
  ) {
    super("The former shop could not be read", options);
    this.name = "ShopProblem";
  }
}

const tokenSchema = z.object({ access_token: z.string().min(1), scope: z.string() });
const amountSchema = z.object({ shopMoney: z.object({ amount: z.string(), currencyCode: z.string() }) });
const recordSchema = z.object({ legacyResourceId: z.string() }).nullable();
const pageSchema = z.object({
  data: z.object({
    orders: z.object({
      pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
      nodes: z.array(
        z.object({
          legacyResourceId: z.string(),
          name: z.string(),
          processedAt: z.string(),
          cancelledAt: z.string().nullable(),
          test: z.boolean(),
          email: z.string().nullable(),
          note: z.string().nullable(),
          displayFinancialStatus: z.string().nullable(),
          totalPriceSet: amountSchema,
          totalRefundedSet: amountSchema,
          transactions: z.array(z.object({ kind: z.string(), status: z.string(), processedAt: z.string().nullable() })),
          lineItems: z.object({
            pageInfo: z.object({ hasNextPage: z.boolean() }),
            nodes: z.array(z.object({ name: z.string(), variantTitle: z.string().nullable(), sku: z.string().nullable(), quantity: z.int(), product: recordSchema, variant: recordSchema })),
          }),
        }),
      ),
    }),
  }),
});
type Node = z.infer<typeof pageSchema>["data"]["orders"]["nodes"][number];

const query = `query Orders($after: String, $filter: String) {
  orders(first: ${ordersAtOnce}, after: $after, query: $filter, sortKey: ID) {
    pageInfo { hasNextPage endCursor }
    nodes {
      legacyResourceId name processedAt cancelledAt test email note displayFinancialStatus
      totalPriceSet { shopMoney { amount currencyCode } }
      totalRefundedSet { shopMoney { amount currencyCode } }
      transactions(first: ${transactionsAtOnce}) { kind status processedAt }
      lineItems(first: ${linesAtOnce}) { pageInfo { hasNextPage } nodes { name variantTitle sku quantity product { legacyResourceId } variant { legacyResourceId } } }
    }
  }
}`;

async function send(url: string, headers: Record<string, string>, body: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers: { Accept: "application/json", ...headers }, body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    throw new ShopProblem("notReached", 120, { cause: error });
  }
  if (response.ok) return response;
  if (response.status === 429) throw new ShopProblem("busy", waitOf(response.headers.get("Retry-After")));
  throw response.status >= 500 ? new ShopProblem("notReached", 120) : new ShopProblem("refused");
}

/** At most a day, whatever was sent. */
function waitOf(header: string | null): number {
  const seconds = Math.ceil(Number(header));
  return header && seconds > 0 ? Math.min(seconds, 86_400) : 10;
}

/** A key for one day. It is asked for each time, so that no server has to keep one. */
async function keyFor({ store, clientId, clientSecret }: ShopSettings): Promise<{ key: string; isLimited: boolean }> {
  const form = new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret });
  const response = await send(`https://${store}/admin/oauth/access_token`, { "Content-Type": "application/x-www-form-urlencoded" }, form.toString());
  const { access_token: key, scope } = await readJson(response, tokenSchema);
  const scopes = scope.split(/[\s,]+/).filter(Boolean);
  if (scopes.some((name) => name.includes("write_"))) throw new ShopProblem("mayWrite");
  if (!scopes.includes("read_orders") || !scopes.includes("read_products")) throw new ShopProblem("refused");
  // Without it the shop leaves out what is older than 60 days, and says nothing about it.
  return { key, isLimited: !scopes.includes("read_all_orders") };
}

/** What our key can do now. */
export const tryConnection = (settings: ShopSettings): Promise<"limited" | "ready"> => traced("formerShop.try", async () => ((await keyFor(settings)).isLimited ? "limited" : "ready"));

async function readJson<Schema extends z.ZodType>(response: Response, schema: Schema): Promise<z.infer<Schema>> {
  const result = schema.safeParse(await response.json().catch(() => undefined));
  if (!result.success) throw new ShopProblem("otherVersion");
  return result.data;
}

const errorsSchema = z.object({
  errors: z.array(z.object({ extensions: z.object({ code: z.string().optional() }).optional() })).min(1),
  extensions: z.object({ cost: z.object({ requestedQueryCost: z.number(), throttleStatus: z.object({ currentlyAvailable: z.number(), restoreRate: z.number().positive() }) }) }).optional().catch(undefined),
});

/** The shop answers with the status of a success also when it is busy, or when something is not allowed. */
function problemIn(body: unknown): ShopProblem | null {
  const refused = errorsSchema.safeParse(body);
  if (!refused.success) return null;
  const codes = refused.data.errors.map(({ extensions }) => extensions?.code);
  if (codes.includes("THROTTLED")) {
    const cost = refused.data.extensions?.cost;
    const seconds = cost ? Math.ceil((cost.requestedQueryCost - cost.throttleStatus.currentlyAvailable) / cost.throttleStatus.restoreRate) : 0;
    return new ShopProblem("busy", seconds > 0 ? Math.min(seconds, 3600) : 10);
  }
  return codes.some((code) => code === "INTERNAL_SERVER_ERROR" || code === "TIMEOUT") ? new ShopProblem("notReached", 120) : new ShopProblem("refused");
}

/** One page of orders, and where the next one begins. Null after the last. */
export const readPage = (settings: ShopSettings, { cursor, from, to }: PageAsked): Promise<{ orders: ReadOrder[]; next: string | null }> =>
  traced("formerShop.readPage", async () => {
    const { key } = await keyFor(settings);
    const response = await send(
      `https://${settings.store}/admin/api/${apiVersion}/graphql.json`,
      { "Content-Type": "application/json", "X-Shopify-Access-Token": key },
      JSON.stringify({ query, variables: { after: cursor, filter: `updated_at:>='${from}' AND updated_at:<'${to}'` } }),
    );
    if (response.headers.get("X-Shopify-API-Version") !== apiVersion) throw new ShopProblem("otherVersion");
    const body: unknown = await response.json().catch(() => undefined);
    const problem = problemIn(body);
    if (problem) throw problem;
    const page = pageSchema.safeParse(body);
    if (!page.success) throw new ShopProblem("otherVersion");
    const { nodes, pageInfo } = page.data.data.orders;
    if (pageInfo.hasNextPage && (!pageInfo.endCursor || pageInfo.endCursor === cursor)) throw new ShopProblem("otherVersion");
    return { orders: nodes.map(toRead), next: pageInfo.hasNextPage ? pageInfo.endCursor : null };
  });

function toRead(node: Node): ReadOrder {
  const money = node.totalPriceSet.shopMoney;
  return toOrder({
    id: node.legacyResourceId,
    number: node.name,
    paidAt: paidAtOf(node),
    state: node.displayFinancialStatus ?? "",
    isCancelled: node.cancelledAt !== null,
    isTest: node.test,
    currency: money.currencyCode,
    total: money.amount,
    refunded: node.totalRefundedSet.shopMoney.amount,
    products: node.lineItems.nodes.map(({ name, sku, quantity, product, variant, variantTitle }) => ({
      name, sku: sku ?? "", quantity, productId: product?.legacyResourceId ?? null, variantId: variant?.legacyResourceId ?? null, variant: variantTitle,
    })),
    isCut: node.lineItems.pageInfo.hasNextPage,
    email: node.email ?? "",
    hasNote: (node.note ?? "").trim() !== "",
  });
}

/** When the last part of the money came in. A free order, or one whose payment was only written down, has no transaction. */
function paidAtOf({ displayFinancialStatus, processedAt, transactions }: Node): string {
  if (!["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(displayFinancialStatus ?? "")) return "";
  const times = transactions.filter(({ kind, status }) => (kind === "SALE" || kind === "CAPTURE") && status === "SUCCESS").flatMap((payment) => payment.processedAt ?? []);
  return times.sort((one, other) => Date.parse(one) - Date.parse(other)).at(-1) ?? processedAt;
}
