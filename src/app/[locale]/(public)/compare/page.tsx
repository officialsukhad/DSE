import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ComparePage } from "../../../../components/catalogue/compare-page";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  // What it shows depends on what a visitor chose. Search engines list the courses themselves, which they reach from here.
  return { title: t("compare.title"), robots: { index: false, follow: true } };
}

export default async function Page({ params }: Props) {
  setRequestLocale((await params).locale);
  // The address holds what was chosen, and only the browser knows it while this page is built ahead of time.
  return (
    <Suspense>
      <ComparePage />
    </Suspense>
  );
}
