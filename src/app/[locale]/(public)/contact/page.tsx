import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { InformationPage } from "../../../../components/site/reading-page";
import { informationMetadata, readInformation } from "../read-information";

type Props = { params: Promise<{ locale: Locale }> };

export const generateMetadata = async ({ params }: Props): Promise<Metadata> =>
  informationMetadata("contact", (await params).locale);

export default async function Page({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const page = await readInformation("contact", locale);
  if (page.outcome === "missing") notFound();
  return <InformationPage pageKey="contact" initial={page.outcome === "found" ? page.data : null} />;
}
