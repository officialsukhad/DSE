"use client";

import "../components/tokens/tokens.css";
import "./global.css";
import { locales } from "../i18n/locales";
import { crash } from "../i18n/messages/crash";

/** Replaces everything when the layout itself fails, so it cannot know the language and shows both. */
export default function GlobalError({ retry }: { error: Error; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <main style={{ display: "grid", gap: "2rem", padding: "2rem 1rem" }}>
          {locales.map((locale) => {
            const { title, message, tryAgain } = crash[locale];
            return (
              <section key={locale} lang={locale}>
                <h1>{title}</h1>
                <p>{message}</p>
                <button type="button" onClick={retry}>
                  {tryAgain}
                </button>
              </section>
            );
          })}
        </main>
      </body>
    </html>
  );
}
