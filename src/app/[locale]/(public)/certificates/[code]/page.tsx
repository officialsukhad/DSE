import type { Metadata } from "next";
import { NextIntlClientProvider, type Locale } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { CertificateCheck } from "../../../../../components/certificates/certificate-check";

type Props = { params: Promise<{ locale: Locale; code: string }> };

/** It holds a person's name, so search engines leave it out. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale });
  return { title: t("certificateCheck.title"), robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  const { locale, code } = await params;
  setRequestLocale(locale);
  const { a11y, action, certificateCheck, error, state } = await getMessages({ locale });
  return (
    <NextIntlClientProvider messages={{ a11y, action, certificateCheck, error, state }}>
      <CertificateCheck code={decodeURIComponent(code)} />
    </NextIntlClientProvider>
  );
}
