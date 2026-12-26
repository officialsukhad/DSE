import type { Locale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { HomePage } from "../../../components/site/home-page";
import type { PageKey } from "../../../contracts/publishing";
import { readInformation } from "./read-information";

export default async function Page({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const part = async (key: PageKey) => {
    const page = await readInformation(key, locale);
    if (page.outcome === "found") return page.data;
    return page.outcome === "missing" ? page.outcome : null;
  };
  const [hero, announcement] = await Promise.all([part("home"), part("announcement")]);
  return <HomePage hero={hero} announcement={announcement} />;
}
