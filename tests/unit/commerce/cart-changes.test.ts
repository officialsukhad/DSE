import { describe, expect, it } from "vitest";
import type { Cart } from "../../../src/contracts/commerce";
import { exampleCart } from "../../support/commerce-examples";
import { cartChanges } from "../../../src/components/commerce/cart-changes";

const cart = exampleCart("en");
const item = cart.items[0]!;
const changed = (change: Partial<Cart>): Cart => ({ ...cart, quote: "another-quote-0001", ...change });

describe("what changed in a cart", () => {
  it("is nothing when the quote is the same", () => {
    expect(cartChanges(cart, cart)).toEqual([]);
  });

  it("names a new price and total", () => {
    const now = changed({ items: [{ ...item, priceCents: 70_000, discountCents: 7_000 }], subtotalCents: 70_000, discountCents: 7_000, totalCents: 63_000 });
    expect(cartChanges(cart, now)).toEqual([
      { kind: "price", title: item.title, before: 63_000, after: 70_000 },
      { kind: "total", before: 56_700, after: 63_000 },
    ]);
  });

  it("names a course that is gone, and one that was added elsewhere", () => {
    const other = { ...item, courseId: "00000000-0000-4000-8000-000000000999", title: "Another" };
    expect(cartChanges(cart, changed({ items: [other] }))).toEqual([
      { kind: "gone", title: item.title },
      { kind: "added", title: "Another" },
    ]);
  });

  it("names another batch and another length of access, although the total is the same", () => {
    const parts = item.parts.map((part) => ({ ...part, chosenBatchId: null }));
    expect(cartChanges(cart, changed({ items: [{ ...item, parts }] }))).toEqual([{ kind: "batch", title: item.title }]);
    expect(cartChanges(cart, changed({ items: [{ ...item, accessDays: 30 }] }))).toEqual([{ kind: "access", title: item.title }]);
  });

  it("names a coupon that takes off less", () => {
    const now = changed({ items: [{ ...item, discountCents: 0 }], discountCents: 0, totalCents: 63_000 });
    expect(cartChanges(cart, now)).toEqual([{ kind: "coupon" }, { kind: "total", before: 56_700, after: 63_000 }]);
  });

  it("still says so when only the terms differ", () => {
    expect(cartChanges(cart, changed({}))).toEqual([{ kind: "other" }]);
  });
});
