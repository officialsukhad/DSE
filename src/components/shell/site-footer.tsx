"use client";

import Link from "next/link";
import type { PageKey } from "../../contracts/publishing";
import { usePublishedPages } from "../site/published-pages";
import { SellerDetails } from "../site/seller";
import styles from "./site-shell.module.css";

type FooterLink = {
  label: string;
  href: string;
  /** Shown once any of these pages is published. */
  needs?: readonly PageKey[];
};

type SiteFooterProps = { name: string; tagline: string; seller: string; columns: readonly { title: string; links: readonly FooterLink[] }[] };

export function SiteFooter({ name, tagline, seller, columns }: SiteFooterProps) {
  const published = usePublishedPages();
  return (
    <footer className={styles.footer}>
      <div className={styles.footerBrand}>
        <strong>{name}</strong>
        <span>{tagline}</span>
        <SellerDetails label={seller} />
      </div>
      {columns.map(({ title, links }) => (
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
