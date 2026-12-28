"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { statusSchema, type Status } from "../../contracts/operations";
import { shownMoment } from "../catalogue/format";
import { callApi } from "../identity/api-client";
import styles from "./maintenance-notice.module.css";

/** What people read about a repair: our own words when there are any, and always what works and until when. */
export function MaintenanceWords({ maintenance: { state, startsAt, endsAt, message } }: { maintenance: Status["maintenance"] }) {
  const t = useTranslations("maintenance");
  const locale = useLocale();
  if (state === "off") return null;
  const isOn = state === "readOnly";
  return (
    <>
      <p>
        <strong>{isOn ? t("now") : startsAt ? t("planned", { time: shownMoment(locale, startsAt) }) : t("soon")}</strong> {message[locale]}
      </p>
      <p>
        {t(isOn ? "whatWorks" : "whatHappens")} {endsAt && t("until", { time: shownMoment(locale, endsAt) })}
      </p>
    </>
  );
}

const readAgainMilliseconds = 5 * 60 * 1000;

/** Above every page, while a repair is announced or runs. When the state is not known, nothing is claimed. */
export function MaintenanceNotice() {
  const t = useTranslations("maintenance");
  const [maintenance, setMaintenance] = useState<Status["maintenance"] | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    const read = async () => {
      if (document.visibilityState !== "visible") return;
      const result = await callApi({ method: "GET", path: "/status", reply: statusSchema, signal: stop.signal });
      if (result.ok && !stop.signal.aborted) setMaintenance(result.data.maintenance);
    };
    void read();
    const timer = setInterval(() => void read(), readAgainMilliseconds);
    return () => {
      stop.abort();
      clearInterval(timer);
    };
  }, []);
  return (
    <div role="status" aria-label={t("label")}>
      {maintenance && maintenance.state !== "off" && (
        <div className={styles.notice}>
          <MaintenanceWords maintenance={maintenance} />
        </div>
      )}
    </div>
  );
}
