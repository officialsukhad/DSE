"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button } from "../controls/button";
import styles from "./publishing.module.css";

type OrderedListProps = {
  label: string;
  items: readonly { key: string; name: string; content: ReactNode }[];
  /** Puts the item at `from` at the place `to`. */
  onMove?: ((from: number, to: number) => void) | undefined;
  onRemove?: (index: number) => void;
};

/** A list whose order people change with buttons, so that nobody has to drag. Focus stays on the item that moved. */
export function OrderedList({ label, items, onMove, onRemove }: OrderedListProps) {
  const t = useTranslations("publishing");
  const list = useRef<HTMLOListElement>(null);
  const [said, setSaid] = useState("");

  const move = (from: number, step: 1 | -1) => {
    const to = from + step;
    flushSync(() => {
      onMove?.(from, to);
      setSaid(t("moved", { name: items[from]!.name, position: to + 1, total: items.length }));
    });
    // At either end that button is off, so the other one takes the focus.
    const directions = step === -1 ? ["up", "down"] : ["down", "up"];
    for (const direction of directions) {
      const button = list.current?.querySelector<HTMLButtonElement>(`:scope > li:nth-child(${to + 1}) > [data-buttons] > [data-move=${direction}]`);
      if (button && !button.disabled) return button.focus();
    }
  };
  const remove = (index: number) => {
    flushSync(() => onRemove?.(index));
    list.current?.focus();
  };
  return (
    <>
      <ol ref={list} aria-label={label} tabIndex={-1} className={styles.list}>
        {items.map(({ key, name, content }, index) => (
          <li key={key} className={styles.item}>
            <div className={styles.itemText}>{content}</div>
            <div data-buttons="" className={styles.itemButtons}>
              {onMove && items.length > 1 && (
                <>
                  <Button
                    data-move="up"
                    variant="outline"
                    aria-label={t("moveUpNamed", { name })}
                    isDisabled={index === 0}
                    onPress={() => move(index, -1)}
                  >
                    <span aria-hidden="true">↑</span>
                  </Button>
                  <Button
                    data-move="down"
                    variant="outline"
                    aria-label={t("moveDownNamed", { name })}
                    isDisabled={index === items.length - 1}
                    onPress={() => move(index, 1)}
                  >
                    <span aria-hidden="true">↓</span>
                  </Button>
                </>
              )}
              {onRemove && (
                <Button variant="outline" aria-label={t("removeNamed", { name })} onPress={() => remove(index)}>
                  <span aria-hidden="true">×</span>
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p role="status" className={styles.note}>
        {said}
      </p>
    </>
  );
}

export function moved<Item>(items: readonly Item[], from: number, to: number): Item[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
