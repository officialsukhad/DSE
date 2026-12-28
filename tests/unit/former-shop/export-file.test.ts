import { describe, expect, it } from "vitest";
import { readExport, type PlacedOrder } from "../../../src/server/former-shop/export-file";
import { shopExport } from "../../support/shop-export";

/** In small pieces, so that cells, quotes and Chinese signs are cut in the middle. */
const inPieces = (bytes: Uint8Array, size = 7) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (let from = 0; from < bytes.length; from += size) controller.enqueue(new Uint8Array(bytes.subarray(from, from + size)));
      controller.close();
    },
  });
async function readAll(bytes: Uint8Array, size?: number): Promise<PlacedOrder[]> {
  const orders: PlacedOrder[] = [];
  for await (const order of readExport(inPieces(bytes, size))) orders.push(order);
  return orders;
}
const one = async (order: Parameters<typeof shopExport>[0][number]) => (await readAll(shopExport([order])))[0]!;

describe("the shop's export file", () => {
  it("reads an order with several rows once, wherever the columns are", async () => {
    const orders = await readAll(shopExport([
      { id: "1", email: "Buyer@Example.invalid ", note: 'For my son, "Ming"\nPlease', refunded: "30.5", state: "partially_refunded", lines: [{ name: "代數, 第一冊", sku: "ALG", quantity: 2 }, { name: "Essay", sku: "" }] },
      { id: "2", lines: [{ name: "=SUM(A1)" }] },
    ]));
    expect(orders).toHaveLength(2);
    expect(orders[0]).toMatchObject({
      position: 1, rows: [2, 3], sourceId: "1", number: "#1", payment: "partlyRefunded", currency: "HKD", paidCents: 63_000, refundedCents: 3050, email: "buyer@example.invalid", hasNote: true, isInvalid: false, amountsDiffer: false,
      lines: [{ title: "代數, 第一冊", sku: "ALG", quantity: 2, variantId: null }, { title: "Essay", sku: null, quantity: 1 }],
    });
    expect(orders[1]).toMatchObject({ position: 2, rows: [4], email: null, hasNote: false, lines: [{ title: "=SUM(A1)" }] });
    // Nothing of the note, the name or any other column.
    expect(JSON.stringify(orders)).not.toMatch(/Ming|Tai Man|Made up/);
  });

  it("reads it the same with any size of piece, any line ending and the mark of Excel", async () => {
    // Always the same time: the export is made several times here, and a second may pass in between.
    const at = "2026-01-05 14:03:22 +0800";
    const orders = [{ id: "1", at, note: 'a "b"\r\nc' }, { id: "2", at }];
    const wanted = await readAll(shopExport(orders), 1_000_000);
    for (const size of [1, 2, 3, 100]) expect(await readAll(shopExport(orders), size)).toEqual(wanted);
    for (const ending of ["\r\n", "\r"]) expect(await readAll(shopExport(orders, ending))).toEqual(wanted);
    expect(await readAll(Buffer.concat([Buffer.from("\uFEFF"), shopExport(orders)]))).toEqual(wanted);
  });

  it("says what was paid by the word and the amounts", async () => {
    const payment = async (order: object) => {
      const found = await one({ id: "1", ...order });
      return [found.payment, found.amountsDiffer];
    };
    expect(await payment({})).toEqual(["paid", false]);
    expect(await payment({ refunded: "100.00" })).toEqual(["partlyRefunded", true]);
    expect(await payment({ refunded: "630.00" })).toEqual(["refunded", true]);
    expect(await payment({ state: "refunded", refunded: "630.00" })).toEqual(["refunded", false]);
    expect(await payment({ state: "partially_refunded", refunded: "0" })).toEqual(["partlyRefunded", true]);
    expect(await payment({ state: "voided" })).toEqual(["cancelled", false]);
    expect(await payment({ cancelledAt: "2026-01-05 14:03:22 +0800" })).toEqual(["cancelled", false]);
    expect(await payment({ state: "pending", at: "" })).toEqual(["pending", false]);
    expect(await payment({ at: "" })).toEqual(["unknown", false]);
    expect(await payment({ state: "partially_paid" })).toEqual(["unknown", false]);
    expect(await payment({ state: "a_new_word" })).toEqual(["unknown", false]);
  });

  it("keeps an order that cannot be right, and says so", async () => {
    for (const order of [
      { total: "6,300" }, { total: "-1" }, { total: "1.005" }, { total: "2000000.01" }, { currency: "hkd" }, { at: "2026-01-05 14:03:22" }, { at: "2026-13-45 14:03:22 +0800" }, { number: " " }, { lines: [{ name: "" }] }, { lines: [{ quantity: -1 }] },
      { lines: Array.from({ length: 101 }, () => ({})) },
    ]) expect((await one({ id: "1", ...order })).isInvalid, JSON.stringify(order).slice(0, 60)).toBe(true);
    expect((await one({ id: "1", lines: [{}, { quantity: 0, name: "Taken out" }] })).isInvalid).toBe(false);
  });

  it("keeps the same number twice as two orders", async () => {
    expect((await readAll(shopExport([{ id: "1", number: "#7" }, { id: "2", number: "#7" }]))).map(({ number }) => number)).toEqual(["#7", "#7"]);
  });

  it("refuses what is no export", async () => {
    const good = shopExport([{ id: "1" }]).toString();
    const problem = (bytes: Uint8Array) => readAll(bytes).then(() => null, (error: { problem?: string }) => error.problem ?? error);
    expect(await problem(Buffer.from(""))).toBe("empty");
    expect(await problem(Buffer.from(good.replace("Paid at", "Paid on")))).toBe("missingColumn");
    expect(await problem(Buffer.from(good.replace("Tags", "Email")))).toBe("notCsv");
    expect(await problem(Buffer.from([...Buffer.from(good), 0xff, 0xfe]))).toBe("notUtf8");
    expect(await problem(Buffer.from(good.replace("#1", '"#1')))).toBe("notCsv");
    expect(await problem(Buffer.from(`${good}#2,too,short\n`))).toBe("notCsv");
    expect(await problem(Buffer.from(good.replace("Made up", "Made\0up")))).toBe("notCsv");
  });

  it("takes 20,000 orders and not one more", async () => {
    const orders = Array.from({ length: 20_001 }, (_, index) => ({ id: String(index + 1), at: "2026-01-05 14:03:22 +0800" }));
    expect(await readAll(shopExport(orders.slice(1)), 65_536)).toHaveLength(20_000);
    await expect(readAll(shopExport(orders), 65_536)).rejects.toMatchObject({ problem: "tooManyOrders" });
  }, 30_000); // Half a second on a quiet computer.
});
