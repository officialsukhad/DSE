import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import { Suspense, type ReactNode } from "react";
import { SaveNotice } from "../../../components/catalogue/save-notice";
import { isLocale } from "../../../i18n/locales";

type LayoutProps = { params: Promise<{ locale: string }>; children: ReactNode };

/** Courses and information that anyone may read. They work in the browser, so they get the wording for it. */
export default async function PublicLayout({ params, children }: LayoutProps) {
  const { locale } = await params;
  if (!isLocale(locale)) return null;
  setRequestLocale(locale);
  const messages = await getMessages({ locale });
  const { a11y, action, banners, batch, brand, buying, catalogue, compare, course, coursePage, error, policyChanges, reviews, search, site, state } = messages;
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{ a11y, action, banners, batch, brand, buying, catalogue, compare, course, coursePage, error, policyChanges, reviews, search, site, state }}
    >
      {children}
      <Suspense>
        <SaveNotice />
      </Suspense>
    </NextIntlClientProvider>
  );
}
