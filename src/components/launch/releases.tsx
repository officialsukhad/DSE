"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { releaseSchema, releasesResponseSchema, reviewReleaseRequestSchema, type Release } from "../../contracts/launch";
import { linkedPagePath } from "../../contracts/routes";
import { useOwnPages } from "../account/use-own-pages";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, Said, Section, StateBadge } from "../commerce/parts";
import { Action } from "../operations/action";

export const shortSha = (sha: string) => sha.slice(0, 7);
const looks = { live: "good", replaced: undefined, rolledBack: "wait" } as const;

/** What went live. The server writes it down, and people look at it three times afterwards. */
export function Releases() {
  const t = useTranslations("launch");
  const pages = useOwnPages<Release>("/releases", releasesResponseSchema);
  return (
    <Section title={t("releases")}>
      <p>{t("releasesIntro")}</p>
      <ListOfPages pages={pages} label={t("releases")} empty={<p>{t("noReleases")}</p>}>
        {(release) => <OneRelease key={`${release.id} ${release.version}`} start={release} reload={() => void pages.reload()} />}
      </ListOfPages>
    </Section>
  );
}

function OneRelease({ start, reload }: { start: Release; reload: () => void }) {
  const t = useTranslations("launch");
  const locale = useLocale();
  const [release, setRelease] = useState(start);
  const [said, setSaid] = useState("");
  const { id, version, sha, dueReview } = release;
  const name = t("releaseName", { version: shortSha(sha) });
  return (
    <li className={commerce.item}>
      <ReleaseState release={release} />
      <Said>{said}</Said>
      <p>
        <Link href={linkedPagePath(locale, "releaseRecord", { releaseId: id })} aria-label={`${t("openRecord")}: ${name}`}>
          {t("openRecord")}
        </Link>
      </p>
      {dueReview && (
        <>
          <p>{t("due", { point: t(`points.${dueReview}`) })}</p>
          <Action
            id={`review ${id} ${dueReview}`}
            label={t("addReview")}
            named={name}
            intro={t("reviewHelp")}
            fields={[
              { name: "isFine", label: t("result"), kind: "choice", options: [{ id: "yes", label: t("fine") }, { id: "no", label: t("notFine") }] },
              { name: "note", label: t("reviewNote"), help: t("noNames"), kind: "long", max: 1000 },
            ]}
            schema={reviewReleaseRequestSchema}
            reply={releaseSchema}
            call={({ isFine, note }) => ({ path: `/releases/${encodeURIComponent(id)}/reviews`, body: { version, point: dueReview, isFine: isFine === "yes", note } })}
            onDone={(next) => {
              setRelease(next);
              setSaid(t("reviewSaved"));
            }}
            onOutdated={reload}
          />
        </>
      )}
    </li>
  );
}

/** Which version, since when, and what people saw afterwards. */
export function ReleaseState({ release: { sha, deployedAt, approvedBy, state, wasAutomatic, reviews } }: { release: Release }) {
  const t = useTranslations("launch");
  const locale = useLocale();
  return (
    <>
      <div className={commerce.itemHead}>
        <span className={commerce.name}>{t("releaseName", { version: shortSha(sha) })}</span>
        <StateBadge look={looks[state]}>{t(`releaseStates.${state}`)}</StateBadge>
      </div>
      <p className={commerce.note}>{[t("liveSince", { time: shownMoment(locale, deployedAt) }), approvedBy && t("approvedBy", { name: approvedBy })].filter(Boolean).join(" · ")}</p>
      {wasAutomatic && <p>{t("wasAutomatic")}</p>}
      {reviews.length > 0 && (
        <ul className={commerce.list} aria-label={t("reviews")}>
          {reviews.map(({ point, isFine, note, byName, at }) => (
            <li key={point}>
              <strong>{t(`points.${point}`)}</strong>: {t(isFine ? "fine" : "notFine")}. {note} <span className={commerce.note}>{[byName, shownMoment(locale, at)].filter(Boolean).join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
