import { notFound } from "next/navigation";

/** Any address with no page of its own, so the "not found" page keeps the header and language. */
export default function MissingPage() {
  notFound();
}
