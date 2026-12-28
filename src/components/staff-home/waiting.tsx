"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { z } from "zod";
import type { Permission } from "../../contracts/permissions";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useWorkspaceViewer } from "../shell/workspace-frame";

const shownAtOnce = 5;

export type Waiting<Item> = {
  title: string;
  /** Left out when everyone in this workspace has their own list, such as questions from Support. */
  permission?: Permission;
  path: `/${string}`;
  query?: Record<string, string>;
  reply: z.ZodType<{ items: Item[]; nextCursor: string | null }>;
  /** The page with all of them. */
  listHref: string;
  item: (item: Item) => { id: string; name: string; note?: string | null; href?: string };
};

/** The first few that wait for this person, from the same list as its own page. Nothing is counted here beyond what was read. */
export function WaitingList<Item>({ title, permission, path, query, reply, listHref, item }: Waiting<Item>) {
  const t = useTranslations("staffHome");
  const viewer = useWorkspaceViewer();
  if (!viewer || (permission && !viewer.permissions.includes(permission))) return null;
  return (
    <Section title={title}>
      <Shown path={withQuery(path, { ...query, limit: String(shownAtOnce) })} reply={reply} title={title} item={item} />
      <p>
        <Link href={listHref} aria-label={`${t("all")}: ${title}`}>
          {t("all")}
        </Link>
      </p>
    </Section>
  );
}

function Shown<Item>({ path, reply, title, item }: { path: `/${string}`; reply: Waiting<Item>["reply"]; title: string; item: Waiting<Item>["item"] }) {
  const t = useTranslations("staffHome");
  const all = useTranslations();
  const { data, failure, reload } = useOwn(path, reply);
  const locale = useLocale();
  if (!data) {
    if (!failure) return <p role="status" data-loading="">{all("a11y.loadingContent")}</p>;
    return (
      <>
        <FormProblem failure={failure} waitSeconds={0} />
        <div>
          <Button variant="outline" onPress={() => void reload()}>
            {all("action.tryAgain")}
          </Button>
        </div>
      </>
    );
  }
  if (data.items.length === 0) return <p>{t("nothing")}</p>;
  const count = new Intl.NumberFormat(locale).format(data.items.length);
  return (
    <>
      <p className={commerce.note}>{data.nextCursor ? t("more", { count }) : t("count", { count: data.items.length })}</p>
      <ul className={commerce.list} aria-label={title}>
        {data.items.map((one) => {
          const { id, name, note, href } = item(one);
          return (
            <li key={id}>
              {href ? <Link href={href}>{name}</Link> : <strong>{name}</strong>}
              {note && <span className={commerce.note}> · {note}</span>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
