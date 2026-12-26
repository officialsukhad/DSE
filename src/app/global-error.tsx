"use client";

import "../components/tokens/tokens.css";
import "./global.css";
import { locales } from "../i18n/locales";
import { messages } from "../i18n/messages";

/** Replaces everything when the layout itself fails, so it cannot know the language and shows both. */
export default function GlobalError({ retry }: { error: Error; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <main style={{ display: "grid", gap: "2rem", padding: "2rem 1rem" }}>
          {locales.map((locale) => {
            const { action, error } = messages[locale];
            return (
              <section key={locale} lang={locale}>
                <h1>{error.internal.title}</h1>
                <p>{error.internal.messageWithoutRequestId}</p>
                <button type="button" onClick={retry}>
                  {action.tryAgain}
                </button>
              </section>
            );
          })}
        </main>
      </body>
    </html>
  );
}
