import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState } from "react";

export type { PDFDocumentProxy };

let library: Promise<typeof import("pdfjs-dist")> | null = null;

/** Loaded only by a page that opens a PDF. The files under `/pdf` are of the same version. */
export function pdfLibrary() {
  library ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((pdf) => {
    pdf.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    return pdf;
  });
  return library;
}

export const contentPath = (fileId: string) => `/api/v1/files/${encodeURIComponent(fileId)}/content`;

/** `gone` is what the server no longer shows this person, `unreadable` is a file that is no usable PDF. */
export type PdfFailure = "gone" | "unreadable" | "failed";

/** Opens a PDF of this site. No script in it runs. */
export function usePdf(fileId: string | null) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; pdf: PDFDocumentProxy | null; failure: PdfFailure | null } | null>(null);
  const key = `${attempt} ${fileId}`;
  useEffect(() => {
    if (!fileId) return;
    let isOver = false;
    let close = () => {};
    void (async () => {
      let isServer = false;
      try {
        const { getDocument } = await pdfLibrary();
        if (isOver) return;
        const task = getDocument({
          url: contentPath(fileId),
          cMapUrl: "/pdf/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/pdf/standard_fonts/",
          wasmUrl: "/pdf/wasm/",
          enableXfa: false,
        });
        close = () => void task.destroy();
        // A file behind a password cannot be read by the students either.
        task.onPassword = () => {
          isServer = false;
          close();
          if (!isOver) setLoaded({ key, pdf: null, failure: "unreadable" });
          isOver = true;
        };
        const pdf = await task.promise;
        if (!isOver) setLoaded({ key, pdf, failure: null });
      } catch (error) {
        if (isOver) return;
        const { name, status } = error as { name?: string; status?: number };
        isServer = name === "ResponseException";
        const failure = isServer && (status === 404 || status === 401 || status === 403) ? "gone" : name === "InvalidPDFException" ? "unreadable" : "failed";
        setLoaded({ key, pdf: null, failure });
      }
    })();
    return () => {
      isOver = true;
      close();
    };
  }, [fileId, key]);
  const current = fileId && loaded?.key === key ? loaded : null;
  return { pdf: current?.pdf ?? null, failure: current?.failure ?? null, reload: () => setAttempt((count) => count + 1) };
}
