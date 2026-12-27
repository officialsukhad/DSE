"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./pdf-page.module.css";
import { pdfLibrary, type PDFDocumentProxy } from "./pdf";

/** iPhones give up on a larger drawing. */
const mostPixels = 16_000_000;

type PdfPageProps = {
  pdf: PDFDocumentProxy;
  number: number;
  /** 1 is as wide as the room there is. */
  zoom: number;
  /** Over the page and under its text, in parts of its width and height. */
  marks?: ReactNode;
  /** The text of the page, once it can be selected. */
  onText?: ((layer: HTMLElement) => void) | undefined;
};

/** One page of a PDF, drawn, with its real text on top so that it can be selected, searched and read out. */
export function PdfPage({ pdf, number, zoom, marks, onText }: PdfPageProps) {
  const t = useTranslations("pdf");
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const latestOnText = useRef(onText);
  const [width, setWidth] = useState(0);
  const [size, setSize] = useState<{ width: number; height: number; scale: number } | null>(null);
  const [state, setState] = useState<"drawing" | "done" | "noText" | "failed">("drawing");

  useEffect(() => {
    latestOnText.current = onText;
  });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (width === 0) return;
    let isOver = false;
    let stop = () => {};
    void (async () => {
      try {
        const { TextLayer } = await pdfLibrary();
        const page = await pdf.getPage(number);
        const natural = page.getViewport({ scale: 1 });
        const scale = (width / natural.width) * zoom;
        const viewport = page.getViewport({ scale });
        if (isOver) return;
        setSize({ width: viewport.width, height: viewport.height, scale });
        const sharpness = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(mostPixels / (viewport.width * viewport.height)));
        // Drawn apart first, so that the page before it stays until this one is ready.
        const drawing = document.createElement("canvas");
        drawing.width = Math.floor(viewport.width * sharpness);
        drawing.height = Math.floor(viewport.height * sharpness);
        const render = page.render({ canvas: drawing, viewport, transform: [sharpness, 0, 0, sharpness, 0, 0] });
        stop = () => render.cancel();
        await render.promise;
        const content = await page.getTextContent();
        const shown = canvas.current;
        const layer = text.current;
        if (isOver || !shown || !layer) return;
        shown.width = drawing.width;
        shown.height = drawing.height;
        shown.getContext("2d")!.drawImage(drawing, 0, 0);
        layer.replaceChildren();
        await new TextLayer({ textContentSource: content, container: layer, viewport }).render();
        if (isOver) return;
        setState(content.items.some((item) => "str" in item && item.str.trim() !== "") ? "done" : "noText");
        latestOnText.current?.(layer);
      } catch {
        if (!isOver) setState("failed");
      }
    })();
    return () => {
      isOver = true;
      stop();
    };
  }, [pdf, number, zoom, width]);

  return (
    <div ref={frame} className={styles.frame}>
      <div
        role="group"
        aria-label={t("page", { number, total: pdf.numPages })}
        aria-busy={state === "drawing"}
        data-page={number}
        className={styles.page}
        style={size ? { width: size.width, height: size.height, ["--total-scale-factor" as string]: size.scale } : undefined}
      >
        <canvas ref={canvas} aria-hidden="true" className={styles.drawing} />
        {marks}
        <div ref={text} className={styles.text} />
      </div>
      {state === "noText" && <p className={styles.note}>{t("noText")}</p>}
      {state === "failed" && (
        <p role="alert" className={styles.note}>
          {t("pageFailed")}
        </p>
      )}
    </div>
  );
}
