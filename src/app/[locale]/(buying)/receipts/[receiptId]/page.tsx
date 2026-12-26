import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { ReceiptPage } from "../../../../../components/commerce/receipt-page";

type Props = { params: Promise<{ locale: Locale; receiptId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  return { title: t("receipt.title") };
}

const paperWording = async (locale: Locale) => {
  const { receipt, buying } = await getMessages({ locale });
  return { paper: receipt.paper, methods: buying.method };
};

export default async function Page({ params }: Props) {
  const { locale, receiptId } = await params;
  setRequestLocale(locale);
  const wording = { en: await paperWording("en"), "zh-HK": await paperWording("zh-HK") };
  return <ReceiptPage receiptId={receiptId} wording={wording} />;
}
