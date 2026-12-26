"use client";

import { useLocale } from "next-intl";
import { sellerResponseSchema } from "../../contracts/commerce";
import { createResource, useResource } from "../identity/resource";

const seller = createResource("/seller", sellerResponseSchema);

type SellerDetailsProps = { label: string; className?: string | undefined };

/** Who sells the courses, and where. Left out until the company's details are set. */
export function SellerDetails({ label, className }: SellerDetailsProps) {
  const locale = useLocale();
  const found = useResource(seller).data?.seller;
  if (!found) return null;
  return (
    <p className={className}>
      {label}
      {locale === "en" && " "}
      {found.name[locale]}
      <br />
      {found.address[locale]}
    </p>
  );
}
