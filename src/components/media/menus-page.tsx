"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { managedMenusSchema, type SiteMenus } from "../../contracts/operations";
import { articlesResponseSchema } from "../../contracts/site-content";
import { useOwn } from "../account/use-own";
import { usePublicRead, withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Said, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { moved, OrderedList } from "../publishing/ordered-list";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { useDraft, type DraftWork } from "../publishing/use-draft";

type Entry = SiteMenus["header"][number];
const pages = ["courses", "digitalNotes", "mockTests", "ourTutors", "insights", "about", "contact", "help"] as const;
const idOf = (entry: Entry) => (entry.kind === "page" ? `page ${entry.key}` : `article ${entry.slug}`);
const places = ["header", "footer"] as const;
const maximum = { header: 10, footer: 20 } as const;

/** The links at the top and the bottom of every public page. */
export function MenusPage({ backHref }: { backHref: string }) {
  return (
    <NeedsPermission anyOf={["page.publish"]}>
      <Menus backHref={backHref} />
    </NeedsPermission>
  );
}

function Menus({ backHref }: { backHref: string }) {
  const t = useTranslations("menusEditor");
  const { data, failure, reload, set } = useOwn("/managed-menus", managedMenusSchema);
  const [said, setSaid] = useState("");
  return (
    <StaffFrame title={t("title")} intro={t("intro")} backHref={backHref} isLoading={!data && !failure} failure={data ? null : failure} onRetry={() => void reload()}>
      <Said>{said}</Said>
      {data && (
        <MenusForm
          menus={data}
          reload={() => void reload()}
          onSaved={(saved) => {
            set(saved);
            setSaid(t("saved"));
          }}
        />
      )}
    </StaffFrame>
  );
}

type Managed = SiteMenus & { version: number };

function MenusForm({ menus, reload, onSaved }: { menus: Managed; reload: () => void; onSaved: (menus: Managed) => void }) {
  const t = useTranslations("menusEditor");
  const all = useTranslations();
  const { version, header, footer } = menus;
  const work = useDraft<SiteMenus>("menus", version, { header, footer });
  const request = useRequest();
  const { failure, isPending, waitSeconds, setFailure } = request;
  const { form } = work;
  const nameOf = useEntryName();
  const save = async () => {
    const result = await request.send({ method: "PUT", path: "/managed-menus", body: { version, ...form }, reply: managedMenusSchema });
    if (!result) return;
    if (result.ok) {
      work.drop();
      onSaved(result.data);
    } else if (result.failure.code === "CONFLICT") reload();
  };
  const choose = (choice: () => void) => () => {
    setFailure(null);
    choice();
  };
  return (
    <Form
      onSubmit={(event) => {
        event.preventDefault();
        if (!work.isOutdated && form.header.length > 0) void save();
      }}
    >
      {work.isOutdated && (
        <div role="alert" className={`${commerce.box} ${commerce.warning}`}>
          <strong>{all("kept.changedElsewhere")}</strong>
          {places.map((place) => (
            <p key={place}>
              {t(place)}: {menus[place].map(nameOf).join(" · ") || t("empty")}
            </p>
          ))}
          <div className={commerce.row}>
            <Button variant="outline" onPress={choose(work.keepMine)}>
              {all("kept.keepMine")}
            </Button>
            <Button variant="outline" onPress={choose(work.drop)}>
              {all("kept.takeOther")}
            </Button>
          </div>
        </div>
      )}
      {places.map((place) => (
        <Links key={place} place={place} work={work} />
      ))}
      {form.header.length === 0 && <p role="alert">{t("headerNeedsOne")}</p>}
      <FormProblem failure={work.isOutdated ? null : failure} waitSeconds={waitSeconds} />
      <div>
        <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0 || work.isOutdated || !work.isChanged || form.header.length === 0}>
          {t("save")}
        </Button>
      </div>
    </Form>
  );
}

function useEntryName() {
  const t = useTranslations();
  const locale = useLocale();
  return (entry: Entry) => (entry.kind === "article" ? t("menusEditor.article", { title: entry.title[locale] }) : entry.key === "help" ? t("site.helpTitle") : t(`menusEditor.pages.${entry.key}`));
}

function Links({ place, work: { form, change } }: { place: (typeof places)[number]; work: DraftWork<SiteMenus> }) {
  const t = useTranslations("menusEditor");
  const nameOf = useEntryName();
  const english = usePublicRead(withQuery("/articles", { locale: "en", limit: "50" }), articlesResponseSchema);
  const chinese = usePublicRead(withQuery("/articles", { locale: "zh-HK", limit: "50" }), articlesResponseSchema);
  const articles = (english.data?.items ?? []).flatMap(({ slug, title }) => {
    const other = chinese.data?.items.find((one) => one.slug === slug);
    return other ? [{ kind: "article" as const, slug, title: { en: title, "zh-HK": other.title } }] : [];
  });
  const items = form[place];
  const set = (next: Entry[]) => change({ [place]: next });
  const offered: Entry[] = [
    // The footer always has the Help Centre, so it cannot be put there twice.
    ...pages.filter((key) => place === "header" || key !== "help").map((key) => ({ kind: "page" as const, key })),
    ...articles,
  ].filter((entry) => !items.some((other) => idOf(other) === idOf(entry)));
  return (
    <Section title={t(place)}>
      <p className={commerce.note}>{t(`${place}Help`)}</p>
      {items.length === 0 ? (
        <p>{t("empty")}</p>
      ) : (
        <OrderedList
          label={t(place)}
          items={items.map((entry) => ({ key: idOf(entry), name: nameOf(entry), content: <strong>{nameOf(entry)}</strong> }))}
          onMove={(from, to) => set(moved(items, from, to))}
          onRemove={(index) => set(items.filter((_, other) => other !== index))}
        />
      )}
      {items.length < maximum[place] && offered.length > 0 && (
        <Select
          label={t(`${place}Add`)}
          placeholder={t("choose")}
          options={offered.map((entry) => ({ id: idOf(entry), label: nameOf(entry) }))}
          value={null}
          onChange={(id) => {
            const entry = offered.find((one) => idOf(one) === id);
            if (entry) set([...items, entry]);
          }}
        />
      )}
      {(english.failure ?? chinese.failure) && <p className={commerce.note}>{t("noArticles")}</p>}
    </Section>
  );
}
