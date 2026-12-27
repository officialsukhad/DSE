"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { z } from "zod";
import { withQuery } from "../catalogue/public-read";
import { useTypedSearch } from "../catalogue/use-typed-search";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import styles from "./commerce.module.css";
import { OwnList } from "./parts";

export type Choice = {
  key: string;
  label: string;
  options: readonly { id: string; label: string }[];
  /** What the list holds without a choice, where that is not everything. */
  unchosen?: string;
  /** Says what it asks the server for. Without it, `key=id`. */
  asks?: (id: string) => Record<string, string>;
};

type StaffListProps<Item> = {
  path: `/${string}`;
  reply: z.ZodType<{ items: Item[]; nextCursor: string | null }>;
  label: string;
  empty: string;
  searchHelp?: string;
  choices: readonly Choice[];
  hasDays?: boolean;
  /** Characters that a search needs. */
  shortestSearch?: number;
  /** Stands over the items, such as an action on all of them. */
  above?: (items: Item[]) => ReactNode;
  children: (item: Item) => ReactNode;
};

const day = /^\d{4}-\d{2}-\d{2}$/;
/** Not the id of any choice. */
const everything = "-";

/**
 * A list for staff with its filters. The choices stand in the page's address, so Back and a change of language keep them.
 * The search does not, because it can be someone's name or email, and an address stays in the browser's history.
 */
export function StaffList<Item>({ path, reply, label, empty, searchHelp, choices, hasDays = false, shortestSearch = 2, above, children }: StaffListProps<Item>) {
  const t = useTranslations("staffOrders");
  const params = useSearchParams();
  const [search, setSearch] = useState("");
  const typed = useTypedSearch("", (text) => setSearch(text.length < shortestSearch ? "" : text));

  const change = (key: string, value: string) => {
    const next = new URLSearchParams(location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    history.replaceState(null, "", next.size > 0 ? `${location.pathname}?${next}` : location.pathname);
  };
  // An address can hold anything, so only what is offered is used.
  const picked = choices.map(({ key, options }) => options.find(({ id }) => id === params.get(key))?.id ?? "");
  const days = { from: params.get("from") ?? "", to: params.get("to") ?? "" };
  const areDaysTurned = day.test(days.from) && day.test(days.to) && days.from > days.to;
  const query: Record<string, string> = {};
  if (search) query.q = search;
  choices.forEach(({ key, asks }, index) => {
    const id = picked[index];
    if (id) Object.assign(query, asks ? asks(id) : { [key]: id });
  });
  if (hasDays && !areDaysTurned) for (const key of ["from", "to"] as const) if (day.test(days[key])) query[key] = days[key];
  const address = withQuery(path, query);
  const isFiltered = Object.keys(query).length > 0 || areDaysTurned;

  return (
    <>
      <div role="search" aria-label={t("filters")} className={styles.filters}>
        {searchHelp && (
          <div className={styles.wideField}>
            <TextField
              type="search"
              label={t("search")}
              help={typed.value.trim().length > 0 && typed.value.trim().length < shortestSearch ? t("searchShort", { count: shortestSearch }) : searchHelp}
              autoComplete="off"
              maxLength={100}
              {...typed.fieldProps}
            />
          </div>
        )}
        {choices.map(({ key, label, options, unchosen }, index) => (
          <Select
            key={key}
            label={label}
            placeholder={unchosen ?? t("all")}
            options={[{ id: everything, label: unchosen ?? t("all") }, ...options]}
            value={picked[index] || everything}
            onChange={(id) => change(key, id === everything || id === null ? "" : String(id))}
          />
        ))}
        {hasDays &&
          (["from", "to"] as const).map((key) => (
            <TextField
              key={key}
              type="date"
              label={t(key)}
              {...(key === "to" && areDaysTurned && { help: t("dateWrong") })}
              value={days[key]}
              onChange={(value) => change(key, value)}
            />
          ))}
      </div>
      {isFiltered && (
        <div>
          <Button
            variant="outline"
            onPress={() => {
              typed.searchNow("");
              history.replaceState(null, "", location.pathname);
            }}
          >
            {t("clear")}
          </Button>
        </div>
      )}
      <OwnList key={address} path={address} reply={reply} label={label} empty={empty} {...(above && { above })}>
        {children}
      </OwnList>
    </>
  );
}
