"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { bannersResponseSchema, type Banner, type bannerPlaces } from "../../contracts/campaigns";
import type { Locale } from "../../i18n/locales";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { callApi } from "../identity/api-client";
import { useResource, viewerResource } from "../identity/resource";
import { BannerView } from "./banner-view";
import styles from "./banner.module.css";
import { targetPath } from "./target-path";
import { countShow, isUsedUp, stopShowing } from "./visitor-shows";

type Place = (typeof bannerPlaces)[number];
type BannerPlaceProps = {
  place: Place;
  /** Shown until there is a banner, and when there is none. */
  fallback?: ReactNode;
};

/**
 * The one banner that fits this person best, now. It is asked for after the page has loaded, because it is meant for one person.
 * Whatever goes wrong here, the page goes on without it.
 */
export function BannerPlace(props: BannerPlaceProps) {
  const locale = useLocale();
  const { data, failure } = useResource(viewerResource);
  if (!data && !failure) return props.fallback ?? <Room id={`banner-room-${props.place}`} place={props.place} />;
  // Another person or another language is another question.
  return <OnePlace key={`${data?.viewer?.id} ${locale}`} {...props} locale={locale} isVisitor={!data?.viewer} />;
}

/** Places that had nothing when they were last asked. No room is kept for them on the next page. */
const emptyPlaces = new Set<Place>();

function Room({ id, place }: { id: string; place: Place }) {
  return place === "strip" || emptyPlaces.has(place) ? null : <div id={id} aria-hidden="true" className={styles.room} />;
}

/** Whether taking the room away would move what this person is looking at. */
function isInView(room: HTMLElement | null) {
  if (!room) return false;
  const { top, bottom } = room.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
}

function OnePlace({ place, fallback, locale, isVisitor }: BannerPlaceProps & { locale: Locale; isVisitor: boolean }) {
  const [banners, setBanners] = useState<Banner[] | null>(null);
  const [keepsRoom, setKeepsRoom] = useState(false);
  const roomId = `banner-room-${place}`;
  useEffect(() => {
    const stop = new AbortController();
    void (async () => {
      const result = await callApi({ method: "GET", path: withQuery("/banners", { locale, place }), reply: bannersResponseSchema, signal: stop.signal });
      if (stop.signal.aborted) return;
      const items = result.ok ? result.data.items.filter(({ id }) => !isVisitor || !isUsedUp(id)) : [];
      if (items.length === 0) setKeepsRoom(isInView(document.getElementById(roomId)));
      setBanners(items);
    })();
    return () => stop.abort();
  }, [locale, place, isVisitor, roomId]);
  useEffect(() => {
    if (!banners) return;
    // For the next page. This one keeps what it began with.
    return () => void (banners.length === 0 ? emptyPlaces.add(place) : emptyPlaces.delete(place));
  }, [banners, place]);
  const banner = banners?.[0];
  if (!banner) return fallback ?? (!banners || keepsRoom ? <Room id={roomId} place={place} /> : null);
  return (
    <Shown
      key={banner.showId}
      banner={banner}
      place={place}
      isVisitor={isVisitor}
      onHidden={() => {
        setKeepsRoom(false);
        setBanners(banners.slice(1));
      }}
    />
  );
}

const report = (showId: string, event: "shown" | "pressed" | "hidden") =>
  void callApi({ method: "POST", path: "/banner-events", body: { showId, event }, idempotencyKey: crypto.randomUUID(), outlivesPage: true });

/** Half of it, for this long, counts as shown. */
const shownMilliseconds = 1000;

type ShownProps = { banner: Banner; place: Place; isVisitor: boolean; onHidden: () => void };

function Shown({ banner: { id, showId, button, target, ...texts }, place, isVisitor, onHidden }: ShownProps) {
  const t = useTranslations("banners");
  const locale = useLocale();
  const region = useRef<HTMLElement>(null);
  const isCounted = useRef(false);
  useEffect(() => {
    if (!region.current || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer);
        if (!entry?.isIntersecting || isCounted.current) return;
        timer = setTimeout(() => {
          isCounted.current = true;
          observer.disconnect();
          if (isVisitor) countShow(id);
          report(showId, "shown");
        }, shownMilliseconds);
      },
      { threshold: 0.5 },
    );
    observer.observe(region.current);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [id, showId, isVisitor]);
  const href = targetPath(locale, target);
  return (
    <aside ref={region} aria-label={`${t("label")}: ${texts.title}`}>
      <BannerView
        {...texts}
        isStrip={place === "strip"}
        action={
          href &&
          button && (
            <Link href={href} className={place === "strip" ? undefined : commerce.action} onClick={() => report(showId, "pressed")}>
              {button}
            </Link>
          )
        }
        hide={
          <Button
            aria-label={`${t("hide")}: ${texts.title}`}
            onPress={() => {
              if (isVisitor) stopShowing(id);
              report(showId, "hidden");
              onHidden();
              // The pressed button is gone now.
              document.querySelector<HTMLElement>("main")?.focus();
            }}
          >
            {t("hide")}
          </Button>
        }
      />
    </aside>
  );
}
