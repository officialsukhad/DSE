"use client";

import type { ReactElement, ReactNode } from "react";
import { Menu as AriaMenu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import styles from "./menu.module.css";

type MenuItemOptions = {
  id: string;
  label: string;
  icon?: ReactNode;
  isDisabled?: boolean;
} & ({ href: string; onAction?: never } | { href?: never; onAction: () => void });

type MenuProps = {
  /** A `Button`. Give it an `aria-label` if it shows only an icon. */
  trigger: ReactElement;
  items: readonly MenuItemOptions[];
};

/** U07. Escape and an outside press close it, and focus returns to the trigger. */
export function Menu({ trigger, items }: MenuProps) {
  return (
    <MenuTrigger>
      {trigger}
      <Popover className={styles.popover!} placement="bottom start" containerPadding={12}>
        <AriaMenu className={styles.menu!}>
          {items.map(({ id, label, icon, isDisabled = false, href, onAction }) => (
            <MenuItem
              key={id}
              id={id}
              textValue={label}
              isDisabled={isDisabled}
              className={styles.item!}
              {...(href === undefined ? { onAction } : { href })}
            >
              {icon}
              {label}
            </MenuItem>
          ))}
        </AriaMenu>
      </Popover>
    </MenuTrigger>
  );
}
