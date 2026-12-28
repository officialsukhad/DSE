"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DestinationIcon } from "../icons/destination-icon";
import type { MenuGroup } from "./menu-entries";
import styles from "./menu-list.module.css";

type MenuListProps = {
  groups: readonly MenuGroup[];
  layout: "row" | "column";
  onNavigate?: () => void;
};

/** The links of a menu. The surrounding `nav` or dialog names them. */
export function MenuList({ groups, layout, onNavigate }: MenuListProps) {
  const pathname = usePathname();
  return groups.map(({ heading, entries }, index) => (
    <section key={heading ?? index}>
      {heading && <h2 className={styles.heading}>{heading}</h2>}
      <ul className={`${styles.list} ${styles[layout]}`}>
        {entries.map(({ key, label, href }) => (
          <li key={href}>
            <Link
              href={href}
              className={styles.link}
              aria-current={pathname === href ? "page" : undefined}
              onClick={onNavigate}
            >
              {layout === "column" && <DestinationIcon name={key} />}
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  ));
}
