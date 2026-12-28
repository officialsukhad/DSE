"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { videoUsageSchema, type VideoUsage } from "../../contracts/operations";
import type { Locale } from "../../i18n/locales";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Section } from "../commerce/parts";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import table from "../learning/table.module.css";
import { hongKongToday } from "../learning/time";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { Items } from "./library-pages";

/** P29a, R09. What the videos need and cost. A figure that the company did not give is unknown, and never worked out by us. */
export function VideoManagementPage() {
  return (
    <NeedsPermission anyOf={["integration.manage"]}>
      <Videos />
    </NeedsPermission>
  );
}

const thisMonth = () => hongKongToday().slice(0, 7);
const isMonth = (text: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(text);

function Videos() {
  const t = useTranslations("library");
  const [typed, setTyped] = useState(thisMonth);
  const [month, setMonth] = useState(thisMonth);
  return (
    <PageFrame title={t("videos")} intro={t("videosIntro")} isWide>
      <Section title={t("usage")}>
        <div className={commerce.filters}>
          <TextField
            type="month"
            label={t("month")}
            help={t("monthHelp")}
            maxLength={7}
            value={typed}
            onChange={(text) => {
              setTyped(text);
              if (isMonth(text)) setMonth(text);
            }}
          />
        </div>
        <Usage key={month} month={month} />
      </Section>
      <Section title={t("allVideos")}>
        <Items kind="video" isAdmin />
      </Section>
    </PageFrame>
  );
}

const shownBytes = (locale: Locale, bytes: number) =>
  new Intl.NumberFormat(locale, { style: "unit", unit: bytes < 1e9 ? "megabyte" : "gigabyte", maximumFractionDigits: 1 }).format(bytes / (bytes < 1e9 ? 1e6 : 1e9));
const shownDollars = (locale: Locale, cents: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "code" }).format(cents / 100);

function Usage({ month }: { month: string }) {
  const t = useTranslations("library");
  const { data, failure } = useOwn(withQuery("/video-usage", { month }), videoUsageSchema);
  if (!data) return failure ? <FormProblem failure={failure} waitSeconds={0} /> : <p role="status" data-loading="">{t("loading")}</p>;
  return <Figures usage={data} />;
}

function Figures({ usage: { asOf, storedBytes, sentBytes, costUsCents, videos, failedVideos, withoutCaptions, playingNow, watchedSeconds, mostWatched } }: { usage: VideoUsage }) {
  const t = useTranslations("library");
  const locale = useLocale();
  const unknown = t("unknown");
  const time = (seconds: number) => (seconds < 3600 ? t("minutes", { count: Math.floor(seconds / 60) }) : t("hours", { count: Math.floor(seconds / 3600) }));
  const company = [
    [t("stored"), storedBytes === null ? unknown : shownBytes(locale, storedBytes)],
    [t("sent"), sentBytes === null ? unknown : shownBytes(locale, sentBytes)],
    [t("cost"), costUsCents === null ? unknown : shownDollars(locale, costUsCents)],
  ] as const;
  const own = [
    [t("videoCount"), String(videos)],
    [t("failedVideos"), String(failedVideos)],
    [t("withoutCaptions"), String(withoutCaptions)],
    [t("playingNow"), String(playingNow)],
    [t("watched"), time(watchedSeconds)],
  ] as const;
  return (
    <>
      <h3>{t("fromCompany")}</h3>
      <p className={commerce.note}>{asOf ? t("asOf", { time: shownMoment(locale, asOf) }) : t("noFigures")}</p>
      <Facts facts={company} />
      <h3>{t("fromUs")}</h3>
      <Facts facts={own} />
      {mostWatched.length > 0 && (
        <>
          <h3>{t("mostWatched")}</h3>
          <div className={table.scroll} tabIndex={0} role="group" aria-label={t("mostWatched")}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th scope="col">{t("video")}</th>
                  <th scope="col">{t("course")}</th>
                  <th scope="col">{t("watched")}</th>
                </tr>
              </thead>
              <tbody>
                {mostWatched.map(({ videoId, title, courseTitle, watchedSeconds: seconds }) => (
                  <tr key={videoId}>
                    <th scope="row">{shownIn(locale, title)}</th>
                    <td>{shownIn(locale, courseTitle)}</td>
                    <td>{time(seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export function Facts({ facts }: { facts: readonly (readonly [label: string, value: string])[] }) {
  return (
    <dl className={commerce.totals}>
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
