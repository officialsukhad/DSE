import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import { Suspense, type ReactNode } from "react";
import { SessionDialog } from "../../../components/identity/session-dialog";
import { isLocale } from "../../../i18n/locales";

type LayoutProps = { params: Promise<{ locale: string }>; children: ReactNode };

/** These pages work in the browser, so they get the wording for it. Other public pages do not carry it. */
export default async function IdentityLayout({ params, children }: LayoutProps) {
  const { locale } = await params;
  if (!isLocale(locale)) return null;
  const { a11y, account, action, announcement, buying, dataRequests, error, feedback, form, identity, noticePreferences, preferences, shared, state } = await getMessages({ locale });
  return (
    <NextIntlClientProvider locale={locale} messages={{ a11y, account, action, announcement, buying, dataRequests, error, feedback, form, identity, noticePreferences, preferences, shared, state }}>
      {/* The query, which holds the page to return to, is known only in the browser. */}
      <Suspense>{children}</Suspense>
      <SessionDialog />
    </NextIntlClientProvider>
  );
}
