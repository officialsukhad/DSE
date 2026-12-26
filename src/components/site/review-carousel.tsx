"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { linkedPagePath } from "../../contracts/routes";
import type { Review } from "../../contracts/site-content";
import { Button } from "../controls/button";
import styles from "./review-carousel.module.css";

const showMilliseconds = 8000;
const swipeDistance = 40;

const reducedMotion = "(prefers-reduced-motion: reduce)";
const watchMotion = (listener: () => void) => {
  const query = matchMedia(reducedMotion);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};

/**
 * One review at a time. It moves on by itself only while nobody is pointing at it or in it, and never with reduced motion.
 * Any press stops it until "Play".
 */
export function ReviewCarousel({ reviews }: { reviews: readonly Review[] }) {
  const t = useTranslations("reviews");
  const locale = useLocale();
  const total = reviews.length;
  const [current, setCurrent] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHeld, setIsHeld] = useState(false);
  const isStill = useSyncExternalStore(watchMotion, () => matchMedia(reducedMotion).matches, () => true);
  const swipeStart = useRef<number | null>(null);
  const isPlaying = total > 1 && !isPaused && !isStill;

  useEffect(() => {
    if (!isPlaying || isHeld) return;
    const timer = setTimeout(() => setCurrent((index) => (index + 1) % total), showMilliseconds);
    return () => clearTimeout(timer);
  }, [isPlaying, isHeld, current, total]);

  const show = (index: number) => {
    setIsPaused(true);
    setCurrent((index + total) % total);
  };
  const endSwipe = (event: PointerEvent) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (start === null || total < 2) return;
    const distance = event.clientX - start;
    if (Math.abs(distance) >= swipeDistance) show(distance < 0 ? current + 1 : current - 1);
  };
  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label={t("region")}
      className={styles.carousel}
      onMouseEnter={() => setIsHeld(true)}
      onMouseLeave={() => setIsHeld(false)}
      onFocus={() => setIsHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsHeld(false);
      }}
    >
      {/* Every review takes the same place, so the tallest one sets the height and nothing below moves. */}
      <div
        aria-live={isPlaying && !isHeld ? "off" : "polite"}
        className={styles.slides}
        onPointerDown={(event) => {
          if (event.pointerType !== "mouse") swipeStart.current = event.clientX;
        }}
        onPointerUp={endSwipe}
        onPointerCancel={() => {
          swipeStart.current = null;
        }}
      >
        {reviews.map(({ id, displayName, language, quote, stars, course }, index) => (
          <figure
            key={id}
            aria-label={t("position", { number: index + 1, total })}
            aria-hidden={index !== current}
            inert={index !== current}
            className={index === current ? styles.current : styles.slide}
          >
            <div role="img" aria-label={t("stars", { count: stars })} className={styles.stars}>
              {"★".repeat(stars)}
              <span className={styles.noStar}>{"★".repeat(5 - stars)}</span>
            </div>
            <blockquote lang={language}>{quote}</blockquote>
            <figcaption>
              <strong lang={language}>{displayName}</strong>
              {course && (
                <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: course.slug })}>
                  {t("about", { course: course.title })}
                </Link>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
      {total > 1 && (
        <div className={styles.controls}>
          <div className={styles.dots}>
            {reviews.map(({ id }, index) => (
              <button
                key={id}
                type="button"
                aria-label={t("show", { number: index + 1 })}
                aria-current={index === current ? "true" : undefined}
                className={styles.dot}
                onClick={() => show(index)}
              />
            ))}
          </div>
          {!isStill && <Button onPress={() => setIsPaused(!isPaused)}>{t(isPaused ? "play" : "pause")}</Button>}
          <Button aria-label={t("previous")} variant="outline" onPress={() => show(current - 1)}>
            <Arrow d="m14 6-6 6 6 6" />
          </Button>
          <Button aria-label={t("next")} variant="outline" onPress={() => show(current + 1)}>
            <Arrow d="m10 6 6 6-6 6" />
          </Button>
        </div>
      )}
    </div>
  );
}

function Arrow({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
      <path d={d} />
    </svg>
  );
}
