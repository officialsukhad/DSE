import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import "../../components/tokens/tokens.css";
import "../global.css";
import { SiteShell } from "../../components/shell/site-shell";
import { isLocale, locales } from "../../i18n/locales";

type Params = { params: Promise<{ locale: string }> };

export const generateStaticParams = () => locales.map((locale) => ({ locale }));

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: "brand" });
  return {
    title: { default: t("name"), template: `%s · ${t("name")}` },
    description: t("tagline"),
    icons: "data:,", // No icon yet. This stops browsers asking for a missing /favicon.ico.
    robots: { index: false, follow: false }, // Until launch.
  };
}

export default async function LocaleLayout({ children, params }: Params & { children: ReactNode }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const { action, error, search } = await getMessages({ locale });

  return (
    <html lang={locale}>
      <body>
        {/* The error page and the header search read wording in the browser. The rest of the shell receives it as text. */}
        <NextIntlClientProvider messages={{ action, error, search }}>
          <SiteShell locale={locale}>{children}</SiteShell>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
