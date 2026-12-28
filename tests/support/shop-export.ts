/** A made-up export of orders, with the columns that Shopify's help describes and a few that we do not use. */
export interface MadeUpOrder {
  readonly id: string;
  readonly number?: string;
  readonly email?: string;
  readonly state?: string;
  readonly currency?: string;
  readonly total?: string;
  readonly refunded?: string;
  /** When it was paid. Empty for one that was not. */
  readonly at?: string;
  readonly cancelledAt?: string;
  readonly billing?: string;
  readonly shipping?: string;
  readonly note?: string;
  readonly lines?: readonly { readonly name?: string; readonly sku?: string; readonly quantity?: number }[];
}

const columns = [
  "Name", "Email", "Financial Status", "Paid at", "Accepts Marketing", "Currency", "Subtotal", "Total", "Discount Code", "Created at", "Lineitem quantity", "Lineitem name", "Lineitem price", "Lineitem sku", "Billing Name",
  "Shipping Name", "Notes", "Note Attributes", "Cancelled at", "Payment Method", "Refunded Amount", "Id", "Tags",
];
const quoted = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** `2026-01-05 14:03:22 +0800`, so many days ago. */
export const shopTime = (daysAgo: number) => `${new Date(Date.now() - daysAgo * 86_400_000 + 8 * 3_600_000).toISOString().slice(0, 19).replace("T", " ")} +0800`;

export function shopExport(orders: readonly MadeUpOrder[], ending = "\n"): Buffer {
  const rows = orders.flatMap(({ id, number = `#${id}`, lines = [{}], ...order }) =>
    lines.map(({ name = "Algebra", sku = "ALG", quantity = 1 }, index) => {
      const at = order.at ?? shopTime(10);
      const whole: Record<string, string> = index > 0 ? {} : {
        "Financial Status": order.state ?? "paid", "Paid at": at, Currency: order.currency ?? "HKD", Subtotal: order.total ?? "630.00", Total: order.total ?? "630.00", "Billing Name": order.billing ?? "Tai Man Chan",
        "Shipping Name": order.shipping ?? "", Notes: order.note ?? "", "Cancelled at": order.cancelledAt ?? "", "Refunded Amount": order.refunded ?? "0.00", Id: id, "Payment Method": "Made up",
      };
      const cells: Record<string, string> = { ...whole, Name: number, Email: order.email ?? "", "Created at": at, "Lineitem quantity": String(quantity), "Lineitem name": name, "Lineitem price": "630.00", "Lineitem sku": sku };
      return columns.map((column) => quoted(cells[column] ?? "")).join(",");
    }),
  );
  return Buffer.from([columns.join(","), ...rows, ""].join(ending));
}
