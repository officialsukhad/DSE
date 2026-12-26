"use client";

import { useLocale, useTranslations } from "next-intl";
import { receiptSchema, type Receipt } from "../../contracts/commerce";
import { destinationPath } from "../../contracts/routes";
import type { Viewer } from "../../contracts/viewer";
import type { Messages } from "../../i18n/messages";
import { locales, type Locale } from "../../i18n/locales";
import { useOwn } from "../account/use-own";
import { shownDay } from "../catalogue/format";
import { Button } from "../controls/button";
import { SignedInOnly } from "./buying-frame";
import { shownCents } from "./money";
import { PageFrame } from "./parts";
import styles from "./receipt-page.module.css";

/** The wording of the paper in every language, because it shows them all. */
export type PaperWording = Record<Locale, { paper: Messages["receipt"]["paper"]; methods: Messages["buying"]["method"] }>;

export function ReceiptPage({ receiptId, wording }: { receiptId: string; wording: PaperWording }) {
  const t = useTranslations("receipt");
  return (
    <SignedInOnly title={t("title")}>
      {(viewer) => <OwnReceipt key={viewer.id} receiptId={receiptId} wording={wording} viewer={viewer} />}
    </SignedInOnly>
  );
}

function OwnReceipt({ receiptId, wording, viewer }: { receiptId: string; wording: PaperWording; viewer: Viewer }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data: receipt, failure, reload } = useOwn(`/receipts/${encodeURIComponent(receiptId)}`, receiptSchema);
  const staff = viewer.workspaces.includes("finance") ? "finance" : "admin";
  const back = viewer.workspaces.includes("student")
    ? { href: destinationPath(locale, "student", "purchases"), label: t("orders.title") }
    : { href: destinationPath(locale, staff, "orders"), label: t("staffOrders.ordersTitle") };
  return (
    <div className={styles.page}>
      <PageFrame
        title={receipt ? t(`orders.receiptKind.${receipt.kind}`, { number: receipt.number }) : t("receipt.title")}
        intro={t("receipt.note")}
        back={back}
        isLoading={!receipt && !failure}
        failure={failure}
        onRetry={() => void reload()}
      >
        <div className={styles.print}>
          <Button variant="primary" onPress={() => window.print()}>
            {t("receipt.print")}
          </Button>
        </div>
        {receipt && <Paper receipt={receipt} wording={wording} />}
      </PageFrame>
    </div>
  );
}

function Paper({ receipt, wording }: { receipt: Receipt; wording: PaperWording }) {
  const isCredit = receipt.kind === "creditNote";
  const both = (text: (locale: Locale) => string) => locales.map((locale) => [locale, text(locale)] as const);
  const label = (key: keyof PaperWording[Locale]["paper"]) => <Both texts={both((locale) => wording[locale].paper[key])} />;
  const day = (moment: string) => <Both texts={both((locale) => shownDay(locale, moment))} />;
  const price = (cents: number) => shownCents("en", cents);
  const { method, issuer, student } = receipt;
  return (
    <article className={styles.paper}>
      <header className={styles.head}>
        <div>
          <p className={styles.issuer}>
            <Both texts={both((locale) => issuer.name[locale])} />
          </p>
          <p>
            <Both isStacked texts={both((locale) => issuer.address[locale])} />
          </p>
          {issuer.registrationNumber && (
            <p>
              {label("registration")}: {issuer.registrationNumber}
            </p>
          )}
        </div>
        <h2>{label(receipt.kind)}</h2>
      </header>
      <dl className={styles.facts}>
        <Fact name={label("number")}>{receipt.number}</Fact>
        <Fact name={label("issued")}>{day(receipt.issuedAt)}</Fact>
        <Fact name={label("order")}>{receipt.orderNumber}</Fact>
        {receipt.receiptNumber && <Fact name={label("corrects")}>{receipt.receiptNumber}</Fact>}
        <Fact name={label("student")}>
          {student.name}
          <br />
          {student.email}
        </Fact>
        <Fact name={label(isCredit ? "paidBackOn" : "paidOn")}>{day(receipt.paidAt)}</Fact>
        {method && (
          <Fact name={label("method")}>
            <Both texts={both((locale) => wording[locale].methods[method])} />
          </Fact>
        )}
        <Fact name={label("reference")}>{receipt.reference}</Fact>
      </dl>
      <table className={styles.lines}>
        <thead>
          <tr>
            <th scope="col">{label("course")}</th>
            <th scope="col">{label("price")}</th>
          </tr>
        </thead>
        <tbody>
          {receipt.lines.map(({ title, priceCents }, index) => (
            <tr key={index}>
              <td>
                <Both isStacked texts={both((locale) => title[locale])} />
              </td>
              <td>{price(priceCents)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {receipt.discountCents > 0 && (
            <>
              <tr>
                <th scope="row">{label("subtotal")}</th>
                <td>{price(receipt.subtotalCents)}</td>
              </tr>
              <tr>
                <th scope="row">{label("discount")}</th>
                <td>−{price(receipt.discountCents)}</td>
              </tr>
            </>
          )}
          <tr className={styles.total}>
            <th scope="row">{label(isCredit ? "paidBack" : "paid")}</th>
            <td>{price(receipt.totalCents)}</td>
          </tr>
        </tfoot>
      </table>
    </article>
  );
}

function Fact({ name, children }: { name: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The same words in each language, marked so that a screen reader says them right. The same text is written once. */
function Both({ texts, isStacked = false }: { texts: readonly (readonly [Locale, string])[]; isStacked?: boolean }) {
  const shown = texts.filter(([, text], index) => texts.findIndex(([, other]) => other === text) === index);
  return shown.map(([locale, text], index) => (
    <span key={locale} lang={locale} className={isStacked ? styles.stacked : undefined}>
      {index > 0 && !isStacked && " "}
      {text}
    </span>
  ));
}
