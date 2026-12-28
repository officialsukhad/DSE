"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "../controls/button";
import styles from "./learning.module.css";
import { PdfPage } from "./pdf-page";
import type { PDFDocumentProxy, PdfFailure } from "./pdf";

export const zoomSteps = [1, 1.25, 1.5, 2, 3] as const;

type DocumentViewProps = { pdf: PDFDocumentProxy | null; failure: PdfFailure | null; reload: () => void };

/** A PDF as staff look it through: a page at a time. The students' reader is `reader-page.tsx`. */
export function DocumentView({ pdf, failure, reload }: DocumentViewProps) {
  const t = useTranslations();
  const [number, setNumber] = useState(1);
  const [zoom, setZoom] = useState(0);
  if (failure) {
    return (
      <div role="alert" className={styles.row}>
        <p>{t(`pdf.${failure}`)}</p>
        {failure === "failed" && (
          <Button variant="outline" onPress={reload}>
            {t("action.tryAgain")}
          </Button>
        )}
      </div>
    );
  }
  if (!pdf) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
  const page = Math.min(number, pdf.numPages);
  return (
    <div className={styles.stack}>
      <div className={styles.row}>
        <Button variant="outline" isDisabled={page === 1} onPress={() => setNumber(page - 1)}>
          {t("pdf.previous")}
        </Button>
        <span role="status">{t("pdf.page", { number: page, total: pdf.numPages })}</span>
        <Button variant="outline" isDisabled={page === pdf.numPages} onPress={() => setNumber(page + 1)}>
          {t("pdf.next")}
        </Button>
        <Button variant="outline" isDisabled={zoom === 0} onPress={() => setZoom(zoom - 1)}>
          {t("pdf.zoomOut")}
        </Button>
        <Button variant="outline" isDisabled={zoom === zoomSteps.length - 1} onPress={() => setZoom(zoom + 1)}>
          {t("pdf.zoomIn")}
        </Button>
      </div>
      <PdfPage pdf={pdf} number={page} zoom={zoomSteps[zoom]!} />
    </div>
  );
}
