"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { contentListSchema, type ContentKind, type ContentSummary } from "../../contracts/publishing";
import { useOwnPages } from "../account/use-own-pages";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { MenusPage } from "../media/menus-page";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { canOrder, editPermission } from "./content-draft";
import { ContentItemPage, NewContent } from "./content-item";
import { shownIn } from "./form-values";
import { moved, OrderedList } from "./ordered-list";
import styles from "./publishing.module.css";
import { NeedsPermission, StaffFrame } from "./staff-frame";
import { StatusLine } from "./status";
import { useAll } from "./use-all";

const newItem = "new";
const menusKind = "menus";

type ContentPageProps = {
  kinds: readonly ContentKind[];
  /** What stays in the address beside the kind and the item. */
  keeps?: Readonly<Record<string, string>>;
};

/**
 * P20a. Writes and publishes one or more kinds of site content.
 * The kind and the open item stand in the address, so that a link, Back and a reload keep the place.
 */
export function ContentPage({ kinds, keeps = {} }: ContentPageProps) {
  return (
    <NeedsPermission anyOf={kinds.map((kind) => editPermission[kind])}>
      <ContentPlace kinds={kinds} keeps={keeps} />
    </NeedsPermission>
  );
}

function ContentPlace({ kinds, keeps }: Required<ContentPageProps>) {
  const permissions = useWorkspaceViewer()?.permissions ?? [];
  const t = useTranslations("menusEditor");
  const query = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() as `/${string}`;
  const allowed = kinds.filter((kind) => permissions.includes(editPermission[kind]));
  const kind = allowed.find((candidate) => candidate === query.get("kind")) ?? allowed[0]!;
  const item = query.get("item");

  const addressOf = (kind: ContentKind, item?: string) =>
    withQuery(pathname, { ...keeps, ...(kinds.length > 1 && { kind }), item });
  const place = `${kind} ${item}`;
  const lastPlace = useRef(place);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The path stays the same, so the shell does not move the focus.
    if (lastPlace.current === place) return;
    lastPlace.current = place;
    page.current?.querySelector("h1")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [place]);

  const back = addressOf(kind);
  const hasMenus = kinds.includes("pages") && permissions.includes("page.publish");
  if (hasMenus && query.get("kind") === menusKind) return <MenusPage backHref={addressOf("pages")} />;
  return (
    <div ref={page}>
      {hasMenus && !item && (
        <p>
          <Link href={withQuery(pathname, { kind: menusKind })}>{t("open")}</Link>
        </p>
      )}
      {item === newItem && kind !== "pages" ? (
        <NewContent key={kind} kind={kind} backHref={back} onCreated={(id) => router.replace(addressOf(kind, id))} />
      ) : item && item !== newItem ? (
        <ContentItemPage key={place} kind={kind} id={item} backHref={back} />
      ) : (
        <ContentList key={kind} kind={kind} kinds={allowed} addressOf={addressOf} />
      )}
    </div>
  );
}

const contentFilters = {
  all: {},
  draft: { working: "draft" },
  scheduled: { working: "scheduled" },
  published: { live: "published" },
  withdrawn: { live: "withdrawn" },
  archived: { archived: "true" },
} as const;
type ContentFilter = keyof typeof contentFilters;

type ContentListProps = {
  kind: ContentKind;
  kinds: readonly ContentKind[];
  addressOf: (kind: ContentKind, item?: string) => string;
};

function ContentList({ kind, kinds, addressOf }: ContentListProps) {
  const t = useTranslations();
  const permissions = useWorkspaceViewer()?.permissions ?? [];
  const [filter, setFilter] = useState<ContentFilter>("all");
  const isOrdered = filter === "all" && canOrder(kind, permissions);
  const filters = (Object.keys(contentFilters) as ContentFilter[]).filter((id) => kind !== "pages" || id !== "archived");
  const path = withQuery(`/site-content/${kind}`, contentFilters[filter]);
  const hrefOf = (id: string) => addressOf(kind, id);
  return (
    <StaffFrame title={t(`content.kind.${kind}`)} intro={t(`content.intro.${kind}`)}>
      {kinds.length > 1 && (
        <nav aria-label={t("content.websiteTabs")} className={styles.row}>
          {kinds.map((other) => (
            <Link key={other} href={addressOf(other)} aria-current={other === kind ? "page" : undefined} className={styles.kind}>
              {t(`content.kind.${other}`)}
            </Link>
          ))}
        </nav>
      )}
      {kind !== "pages" && (
        <p>
          <Link href={addressOf(kind, newItem)}>{t(`content.add.${kind}`)}</Link>
        </p>
      )}
      <Select
        label={t("publishing.show")}
        placeholder={t("publishing.choose")}
        options={filters.map((id) => ({ id, label: t(`publishing.filter.${id}`) }))}
        value={filter}
        onChange={(key) => setFilter(key as ContentFilter)}
      />
      {isOrdered ? <OrderedRows kind={kind} hrefOf={hrefOf} /> : <Rows key={path} path={path} hrefOf={hrefOf} />}
    </StaffFrame>
  );
}

type HrefOf = (id: string) => string;

function useNameOf() {
  const t = useTranslations();
  const locale = useLocale();
  return ({ pageKey, title }: ContentSummary) =>
    pageKey ? t(`content.pageKey.${pageKey}`) : shownIn(locale, title) || t("publishing.untitled");
}

function Rows({ path, hrefOf }: { path: `/${string}`; hrefOf: HrefOf }) {
  const t = useTranslations();
  const nameOf = useNameOf();
  const { items, isLoaded, failure, reload, hasMore, showMore, moreFailure } = useOwnPages(path, contentListSchema);
  if (!isLoaded) {
    if (!failure) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
    return (
      <FormProblem failure={failure} waitSeconds={0} action={<Button onPress={() => void reload()}>{t("action.tryAgain")}</Button>} />
    );
  }
  if (items.length === 0) return <StateMessage kind="empty" title={t("content.none")} />;
  return (
    <>
      <ul className={styles.list}>
        {items.map((item) => (
          <li key={item.id} className={styles.item}>
            <div className={styles.itemText}>
              <Link href={hrefOf(item.id)}>{nameOf(item)}</Link>
              <StatusLine item={item} />
            </div>
          </li>
        ))}
      </ul>
      <FormProblem failure={moreFailure} waitSeconds={0} />
      {hasMore && (
        <div>
          <Button variant="outline" onPress={() => void showMore()}>
            {t("publishing.more")}
          </Button>
        </div>
      )}
    </>
  );
}

/** The whole list, because an order is about every item in it. */
function OrderedRows({ kind, hrefOf }: { kind: ContentKind; hrefOf: HrefOf }) {
  const t = useTranslations();
  const nameOf = useNameOf();
  const { items, hasFailed, reload } = useAll(`/site-content/${kind}`, contentListSchema);
  const [arranged, setArranged] = useState<{ from: ContentSummary[]; to: ContentSummary[] } | null>(null);
  /** The order the server last accepted, until the list is read again. */
  const [saved, setSaved] = useState<{ read: ContentSummary[]; list: ContentSummary[] } | null>(null);
  const [said, setSaid] = useState("");
  const { send, isPending, failure, waitSeconds } = useRequest();
  if (!items) {
    if (!hasFailed) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
    return (
      <StateMessage
        kind="error"
        title={t("publishing.choicesFailed")}
        actions={<Button onPress={reload}>{t("action.tryAgain")}</Button>}
      />
    );
  }
  if (items.length === 0) return <StateMessage kind="empty" title={t("content.none")} />;
  const current = saved?.read === items ? saved.list : items;
  const shown = arranged?.from === current ? arranged.to : current;
  const ids = (list: readonly ContentSummary[]) => list.map(({ id }) => id);
  const isChanged = ids(shown).join() !== ids(current).join();

  const save = async () => {
    setSaid("");
    const body = { from: ids(current), to: ids(shown) };
    const result = await send({ method: "PUT", path: `/site-content/${kind}/order`, body });
    if (!result) return;
    if (result.ok) {
      setSaved({ read: items, list: shown });
      // Anything moved while this was being saved now starts from the saved order.
      setArranged((latest) => latest && { from: shown, to: latest.to });
      setSaid(t("content.orderSaved"));
    } else if (result.failure.code === "CONFLICT") {
      setSaid(t("content.orderChanged"));
      reload();
    }
  };
  return (
    <>
      {items.length > 1 && <p className={styles.note}>{t("content.orderHelp")}</p>}
      <OrderedList
        label={t(`content.kind.${kind}`)}
        items={shown.map((item) => ({
          key: item.id,
          name: nameOf(item),
          content: (
            <>
              <Link href={hrefOf(item.id)}>{nameOf(item)}</Link>
              <StatusLine item={item} />
            </>
          ),
        }))}
        onMove={(from, to) => {
          setSaid("");
          setArranged({ from: current, to: moved(shown, from, to) });
        }}
      />
      <FormProblem failure={failure?.code === "CONFLICT" ? null : failure} waitSeconds={waitSeconds} />
      <div className={styles.row}>
        {isChanged && (
          <Button variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void save()}>
            {t("content.saveOrder")}
          </Button>
        )}
        <p role="status">{said}</p>
      </div>
    </>
  );
}
