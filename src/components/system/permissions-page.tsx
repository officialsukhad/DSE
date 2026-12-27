"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { permissionTableSchema } from "../../contracts/operations";
import { staffWorkspaces } from "../../contracts/staff";
import { useOwn } from "../account/use-own";
import commerce from "../commerce/commerce.module.css";
import { PageFrame } from "../commerce/parts";
import { Select } from "../controls/select";
import table from "../learning/table.module.css";
import { NeedsPermission } from "../publishing/staff-frame";

/** Who may do what. It is read only: a change of it takes a reviewed change of the code. */
export function PermissionsPage() {
  return (
    <NeedsPermission anyOf={["role.grant"]}>
      <Permissions />
    </NeedsPermission>
  );
}

const everyone = "-";

function Permissions() {
  const t = useTranslations("permissionTable");
  const all = useTranslations();
  const { data, failure, reload } = useOwn("/permission-table", permissionTableSchema);
  const [chosen, setChosen] = useState<string>(everyone);
  const shown = data?.items.filter(({ workspaces }) => chosen === everyone || workspaces.some((one) => one === chosen)) ?? [];
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide isLoading={!data && !failure} failure={data ? null : failure} onRetry={() => void reload()}>
      <div className={commerce.filters}>
        <Select
          label={t("workspace")}
          placeholder={t("workspace")}
          options={[{ id: everyone, label: t("all") }, ...staffWorkspaces.map((id) => ({ id, label: all(`workspace.${id}`) }))]}
          value={chosen}
          onChange={(id) => setChosen(String(id))}
        />
      </div>
      <p role="status" className={commerce.note}>
        {t("count", { count: shown.length })}
      </p>
      <div className={table.scroll} tabIndex={0} role="group" aria-label={t("title")}>
        <table className={table.table}>
          <thead>
            <tr>
              <th scope="col">{t("permission")}</th>
              <th scope="col">{t("holders")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ permission, workspaces }) => (
              <tr key={permission}>
                <th scope="row">{t(`names.${permission}`)}</th>
                <td>{workspaces.length === 0 ? t("nobody") : workspaces.map((one) => all(`workspace.${one}`)).join(" · ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </PageFrame>
  );
}
