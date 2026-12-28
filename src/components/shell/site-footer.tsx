"use client";

import { useLocale } from "next-intl";
import Link from "next/link";
import type { PageKey } from "../../contracts/publishing";
import { usePublishedPages } from "../site/published-pages";
import { SellerDetails } from "../site/seller";
import { hrefOfEntry, useSiteMenus, type LinkLabels } from "./site-menus";
import styles from "./site-shell.module.css";

type FooterLink = {
  label: string;
  href: string;
  /** Shown once any of these pages is published. */
  needs?: readonly PageKey[];
};

type SiteFooterProps = {
  name: string;
  tagline: string;
  seller: string;
  /** Which part of the links that staff chose replaces those of a column. Without it the column always stays. */
  columns: readonly { title: string; links: readonly FooterLink[]; holds?: "courses" | "others" }[];
  links: LinkLabels;
};

export function SiteFooter({ name, tagline, seller, columns, links }: SiteFooterProps) {
  const published = usePublishedPages();
  const locale = useLocale();
  // The help column always stays, because everyone must find help and the policies.
  const chosen = (useSiteMenus()?.footer ?? []).filter((entry) => entry.kind === "article" || entry.key !== "help");
  const linkOf = (entry: (typeof chosen)[number]): FooterLink => ({ label: entry.kind === "article" ? entry.title[locale] : links[entry.key], href: hrefOfEntry(locale, entry) });
  const isCourses = (entry: (typeof chosen)[number]) => entry.kind === "page" && (entry.key === "courses" || entry.key === "digitalNotes" || entry.key === "mockTests");
  const shown = chosen.length === 0 ? columns : columns.map((column) => (column.holds ? { ...column, links: chosen.filter((entry) => isCourses(entry) === (column.holds === "courses")).map(linkOf) } : column));
  return (
    <footer className={styles.footer}>
      <div className={styles.footerBrand}>
        <strong>{name}</strong>
        <span>{tagline}</span>
        <SellerDetails label={seller} />
      </div>
      {shown.filter(({ links }) => links.length > 0).map(({ title, links }) => (
        <div key={title}>
          <h2>{title}</h2>
          <ul>
            {links
              .filter(({ needs }) => !needs || published.some(({ key }) => needs.includes(key)))
              .map(({ label, href }) => (
                <li key={href}>
                  <Link href={href}>{label}</Link>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </footer>
  );
}
