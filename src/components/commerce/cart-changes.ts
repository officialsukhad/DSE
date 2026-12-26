import type { Cart } from "../../contracts/commerce";

export type CartChange =
  | { kind: "price"; title: string; before: number; after: number }
  | { kind: "gone" | "added" | "batch" | "access"; title: string }
  | { kind: "total"; before: number; after: number }
  | { kind: "coupon" | "other" };

const batches = (item: Cart["items"][number]) => item.parts.map(({ chosenBatchId }) => chosenBatchId).join();

/** What is different between the cart that someone agreed to and the cart now. Only what they would care about is named. */
export function cartChanges(before: Cart, after: Cart): CartChange[] {
  const changes: CartChange[] = [];
  for (const old of before.items) {
    const now = after.items.find(({ courseId }) => courseId === old.courseId);
    if (!now) {
      changes.push({ kind: "gone", title: old.title });
      continue;
    }
    if (now.priceCents !== old.priceCents) changes.push({ kind: "price", title: now.title, before: old.priceCents, after: now.priceCents });
    if (batches(now) !== batches(old)) changes.push({ kind: "batch", title: now.title });
    if (now.accessDays !== old.accessDays) changes.push({ kind: "access", title: now.title });
  }
  for (const item of after.items) {
    if (!before.items.some(({ courseId }) => courseId === item.courseId)) changes.push({ kind: "added", title: item.title });
  }
  // A smaller discount can also follow from another price, which is already named.
  if (changes.length === 0 && before.discountCents !== after.discountCents) changes.push({ kind: "coupon" });
  if (before.totalCents !== after.totalCents) changes.push({ kind: "total", before: before.totalCents, after: after.totalCents });
  if (changes.length === 0 && before.quote !== after.quote) changes.push({ kind: "other" });
  return changes;
}
