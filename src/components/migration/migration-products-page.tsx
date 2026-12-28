"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { accessStarts, matchProductRequestSchema, migrationProductSchema, migrationProductsResponseSchema, productStates, type MigrationProduct } from "../../contracts/migration";
import { destinationPath } from "../../contracts/routes";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { useCoursesOnSale } from "../learners/access-change";
import { Action } from "../operations/action";
import { wholeNumber } from "../operations/errors";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";

/** Which product of the former shop is which course. Someone says so for each: nothing is suggested. */
export function MigrationProductsPage() {
  return (
    <NeedsPermission anyOf={["migration.run"]}>
      <Products />
    </NeedsPermission>
  );
}

function Products() {
  const t = useTranslations("migration");
  const all = useTranslations();
  const locale = useLocale();
  const { options, hasFailed } = useCoursesOnSale();
  const [round, setRound] = useState(0);
  const [said, setSaid] = useState("");
  return (
    <PageFrame title={t("products")} intro={t("productsIntro")} back={{ href: destinationPath(locale, "admin", "shopifyMigration"), label: t("title") }} isWide>
      <Said>{said}</Said>
      {hasFailed && <p role="alert">{t("noCourseList")}</p>}
      <StaffList
        key={round}
        path="/migration-products"
        reply={migrationProductsResponseSchema}
        label={t("products")}
        empty={t("noProducts")}
        searchHelp={t("productSearch")}
        choices={[{ key: "state", label: t("productState"), options: productStates.map((id) => ({ id, label: t(`productStates.${id}`) })) }]}
      >
        {(product) => (
          <Product
            key={product.id}
            start={product}
            courses={options ?? []}
            onOutdated={() => {
              setRound((count) => count + 1);
              setSaid(all("shared.changedElsewhere"));
            }}
          />
        )}
      </StaffList>
    </PageFrame>
  );
}

const looks = { waiting: "wait", matched: "good", ignored: undefined } as const;

type ProductProps = { start: MigrationProduct; courses: readonly { id: string; label: string }[]; onOutdated: () => void };

/** It stays in the list after a decision, also when the list is of those that wait. */
function Product({ start, courses, onOutdated }: ProductProps) {
  const t = useTranslations("migration");
  const locale = useLocale();
  const [product, setProduct] = useState(start);
  const [said, setSaid] = useState("");
  const { id, version, sku, title, variant, orders, state, course, access, decidedBy, canChange } = product;
  const name = variant ? `${title}, ${variant}` : title;
  const path: `/${string}` = `/migration-products/${encodeURIComponent(id)}`;
  const decided = (next: MigrationProduct) => {
    setProduct(next);
    setSaid(next.course ? t("productMatched", { name, course: shownIn(locale, next.course.title) }) : t("productIgnored", { name }));
  };
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <span className={commerce.name}>{name}</span>
        <StateBadge look={looks[state]}>{t(`productStates.${state}`)}</StateBadge>
      </div>
      <p className={commerce.note}>
        {sku ? t("productCode", { code: sku }) : t("noProductCode")} · {t("productOrders", { count: orders })}
      </p>
      {course && access && (
        <p>
          <strong>{shownIn(locale, course.title)}</strong> · {t(`accessOf.${access.start}`, { count: access.days })}
        </p>
      )}
      {decidedBy && <p className={commerce.note}>{t("decidedBy", { name: decidedBy })}</p>}
      <Said>{said}</Said>
      {canChange ? (
        <div className={commerce.row}>
          <Action
            id={`match ${id}`}
            label={t(state === "matched" ? "changeMatch" : "match")}
            named={name}
            fields={[
              { name: "courseId", label: t("course"), kind: "choice", options: courses },
              { name: "access.start", label: t("startOf"), kind: "choice", options: accessStarts.map((one) => ({ id: one, label: t(`start.${one}`) })) },
              { name: "access.days", label: t("days"), help: t("daysHelp"), kind: "number", max: 4 },
            ]}
            start={course && access ? { courseId: course.id, "access.start": access.start, "access.days": String(access.days) } : { courseId: "" }} // Not even the only course is chosen for them.
            schema={matchProductRequestSchema}
            reply={migrationProductSchema}
            call={(typed) => ({ method: "PUT", path, body: { state: "matched", version, courseId: typed.courseId, access: { start: typed["access.start"], days: wholeNumber(typed["access.days"]!) } } })}
            onDone={decided}
            onOutdated={onOutdated}
            explain={({ code }) => (code === "ACTION_FORBIDDEN" ? t("cannotMatch") : undefined)}
          />
          {state !== "ignored" && (
            <Action
              id={`ignore ${id}`}
              label={t("ignore")}
              named={name}
              intro={t("ignoreHelp")}
              fields={[{ name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 }]}
              schema={matchProductRequestSchema}
              reply={migrationProductSchema}
              call={({ reason }) => ({ method: "PUT", path, body: { state: "ignored", version, reason } })}
              onDone={decided}
              onOutdated={onOutdated}
            />
          )}
        </div>
      ) : (
        <p className={commerce.note}>{t("productFixed")}</p>
      )}
    </li>
  );
}
