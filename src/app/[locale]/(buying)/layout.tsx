import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { Suspense, type ReactNode } from "react";
import { SessionDialog } from "../../../components/identity/session-dialog";
import { isLocale } from "../../../i18n/locales";

type LayoutProps = { params: Promise<{ locale: string }>; children: ReactNode };

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** The cart, the checkout and receipts. They hold nothing personal: the browser asks for that. */
export default async function BuyingLayout({ params, children }: LayoutProps) {
  const { locale } = await params;
  if (!isLocale(locale)) return null;
  setRequestLocale(locale);
  const messages = await getMessages({ locale });
  const { a11y, account, action, buying, cart, checkout, course, error, form, identity } = messages;
  const { orders, payment, receipt, staffOrders, state } = messages;
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{
        ...{ a11y, account, action, buying, cart, checkout, course, error, form, identity },
        ...{ orders, payment, receipt, staffOrders, state },
      }}
    >
      <Suspense>{children}</Suspense>
      <SessionDialog />
    </NextIntlClientProvider>
  );
}
