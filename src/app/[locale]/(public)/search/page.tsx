import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { SearchPage } from "../../../../components/catalogue/search-page";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  return { title: t("search.title") };
}

export default async function Page({ params }: Props) {
  setRequestLocale((await params).locale);
  // The address holds what was chosen, and only the browser knows it while this page is built ahead of time.
  return (
    <Suspense>
      <SearchPage />
    </Suspense>
  );
}
