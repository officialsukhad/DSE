import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { InformationPage } from "../../../../../components/site/reading-page";
import { legalPageKeys } from "../../../../../contracts/publishing";
import { informationMetadata, readInformation } from "../../read-information";

type Props = { params: Promise<{ locale: Locale; policy: string }> };

const legalKey = (policy: string) => legalPageKeys.find((key) => key === policy);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, policy } = await params;
  const key = legalKey(policy);
  return key ? informationMetadata(key, locale) : {};
}

export default async function Page({ params }: Props) {
  const { locale, policy } = await params;
  const key = legalKey(policy);
  if (!key) notFound();
  setRequestLocale(locale);
  const page = await readInformation(key, locale);
  if (page.outcome === "missing") notFound();
  return <InformationPage key={key} pageKey={key} initial={page.outcome === "found" ? page.data : null} />;
}
