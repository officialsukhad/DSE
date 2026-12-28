"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { managedCertificatesResponseSchema, revokeCertificateRequestSchema } from "../../contracts/certificates";
import { shownDay } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { Said, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { momentOf } from "../learning/time";
import { Action } from "../operations/action";

/** For a Super admin: finds a certificate, and revokes it with a reason that its holder can read. */
export function ManagedCertificates() {
  const t = useTranslations("managedCertificates");
  const locale = useLocale();
  const [said, setSaid] = useState("");
  const [round, setRound] = useState(0);
  const day = (value: string) => shownDay(locale, momentOf(value));
  return (
    <>
      <p>{t("intro")}</p>
      <Said>{said}</Said>
      <StaffList
        key={round}
        path="/managed-certificates"
        reply={managedCertificatesResponseSchema}
        label={t("title")}
        empty={t("none")}
        searchHelp={t("searchHelp")}
        choices={[{ key: "state", label: t("state"), options: (["valid", "revoked"] as const).map((id) => ({ id, label: t(`states.${id}`) })) }]}
      >
        {({ id, version, code, holderName, courseTitle, issuedOn, state, revokedReason, canRevoke }) => (
          <li key={id} className={commerce.item}>
            <strong>{holderName}</strong>
            <p>{courseTitle[locale]}</p>
            <p className={commerce.row}>
              <StateBadge look={state === "valid" ? "good" : undefined}>{t(`states.${state}`)}</StateBadge>
              <span className={commerce.note}>
                {code} · {t("issuedOn", { day: day(issuedOn) })}
              </span>
            </p>
            {revokedReason && <p>{t("reasonWas", { reason: revokedReason })}</p>}
            {canRevoke && (
              <Action
                id={`revoke ${id}`}
                label={t("revoke")}
                named={`${holderName}, ${code}`}
                intro={t("revokeHelp")}
                fields={[{ name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 }]}
                isHeld
                schema={revokeCertificateRequestSchema}
                call={({ reason }) => ({ path: `/managed-certificates/${id}/revoke`, body: { version, reason } })}
                onDone={() => {
                  setSaid(t("done", { code }));
                  setRound((count) => count + 1);
                }}
                onOutdated={() => setRound((count) => count + 1)}
              />
            )}
          </li>
        )}
      </StaffList>
    </>
  );
}
