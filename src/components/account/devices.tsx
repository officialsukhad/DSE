"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { devicesResponseSchema, type Device } from "../../contracts/account";
import { Button } from "../controls/button";
import { failureWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import styles from "../identity/identity.module.css";
import { useRequest } from "../identity/use-request";
import { StateMessage } from "../states/state-message";
import { shownTime } from "./dates";
import { Section } from "./section";
import { useOwnPages } from "./use-own-pages";

/** Where the person is signed in. Signing one out needs no password, because a lost device is urgent. */
export function Devices() {
  const t = useTranslations();
  const locale = useLocale();
  const {
    items: devices,
    failure: loadFailure,
    reload,
    hasMore,
    showMore,
    moreFailure,
  } = useOwnPages("/account/devices", devicesResponseSchema);
  const [message, setMessage] = useState("");
  const { send, isPending, failure, waitSeconds } = useRequest();
  const section = useRef<HTMLElement>(null);

  const end = async (method: "DELETE" | "POST", path: `/${string}`, done: string) => {
    setMessage("");
    const result = await send({ method, path });
    if (!result) return;
    // A device that is already gone is what the person wanted.
    if (result.ok || result.failure.code === "NOT_FOUND") setMessage(done);
    await reload();
    // The pressed button is gone with its device.
    if (result.ok) section.current?.querySelector("h2")?.focus();
  };

  const name = ({ browser, system }: Device) =>
    t("account.device", {
      browser: browser ?? t("account.unknownBrowser"),
      system: system ?? t("account.unknownSystem"),
    });
  return (
    <Section ref={section} title={t("account.devices")} intro={t("account.devicesIntro")}>
      <FormProblem failure={failure?.code === "NOT_FOUND" ? null : failure} waitSeconds={waitSeconds} />
      <p role="status">{message}</p>
      {loadFailure && (
        <StateMessage
          kind="error"
          {...failureWording(t, loadFailure)}
          actions={
            <Button variant="outline" onPress={() => void reload()}>
              {t("action.tryAgain")}
            </Button>
          }
        />
      )}
      <ul className={styles.devices}>
        {devices.map((device) => {
          const date = shownTime(locale, device.lastUsedAt);
          return (
            <li key={device.id}>
              <div>
                <strong>{name(device)}</strong>
                <p className={styles.note}>
                  {device.current ? t("account.thisDevice") : t("account.lastUsed", { date })}
                </p>
              </div>
              {!device.current && (
                <Button
                  variant="outline"
                  aria-label={t("account.signOutDevice", { device: name(device), date })}
                  isDisabled={isPending || waitSeconds > 0}
                  onPress={() =>
                    void end(
                      "DELETE",
                      `/account/devices/${encodeURIComponent(device.id)}`,
                      t("account.deviceSignedOut"),
                    )
                  }
                >
                  {t("action.signOut")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <FormProblem failure={moreFailure} waitSeconds={0} />
      <div className={styles.actions}>
        {hasMore && (
          <Button variant="outline" onPress={() => void showMore()}>
            {t("account.moreDevices")}
          </Button>
        )}
        {devices.some(({ current }) => !current) && (
          <Button
            variant="outline"
            isDisabled={isPending || waitSeconds > 0}
            onPress={() => void end("POST", "/account/devices/sign-out-others", t("account.othersSignedOut"))}
          >
            {t("account.signOutOthers")}
          </Button>
        )}
      </div>
    </Section>
  );
}
