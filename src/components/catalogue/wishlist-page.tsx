"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { wishlistResponseSchema } from "../../contracts/catalogue";
import { destinationPath } from "../../contracts/routes";
import { useOwnPages } from "../account/use-own-pages";
import { Button } from "../controls/button";
import { failureWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import styles from "./catalogue.module.css";
import { CourseGrid } from "./course-card";
import { CoursesLoading } from "./courses-loading";
import { withQuery } from "./public-read";
import { SaveNotice } from "./save-notice";

/** A course whose heart is emptied here stays until the page is opened again, so a slip can be undone. */
export function WishlistPage() {
  if (!useWorkspaceViewer()) return null;
  return <Wishlist />;
}

function Wishlist() {
  const t = useTranslations();
  const locale = useLocale();
  const { items, isLoaded, failure, reload, hasMore, showMore, moreFailure } = useOwnPages(
    withQuery("/wishlist", { locale }),
    wishlistResponseSchema,
  );
  const [isAdding, setIsAdding] = useState(false);
  const add = async () => {
    if (isAdding) return;
    setIsAdding(true);
    await showMore();
    setIsAdding(false);
  };
  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h1>{t("wishlist.title")}</h1>
        <p>{t("wishlist.intro")}</p>
      </div>
      {failure ? (
        <StateMessage
          kind="error"
          {...failureWording(t, failure)}
          actions={
            <Button variant="outline" onPress={() => void reload()}>
              {t("action.tryAgain")}
            </Button>
          }
        />
      ) : !isLoaded ? (
        <CoursesLoading onRetry={() => void reload()} />
      ) : items.length === 0 ? (
        <StateMessage
          kind="empty"
          title={t("wishlist.emptyTitle")}
          message={t("wishlist.empty")}
          actions={<Link href={destinationPath(locale, "public", "courses")}>{t("wishlist.findCourses")}</Link>}
        />
      ) : (
        <CourseGrid courses={items} />
      )}
      <FormProblem failure={moreFailure} waitSeconds={0} />
      {hasMore && (
        <div className={styles.more}>
          <Button variant="outline" isBusy={isAdding} onPress={() => void add()}>
            {t("wishlist.showMore")}
          </Button>
        </div>
      )}
      <SaveNotice />
    </div>
  );
}
