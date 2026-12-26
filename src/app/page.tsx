import { locales } from "../i18n/locales";
import { messages } from "../i18n/messages";

/** Placeholder. S01.3 replaces it with the bilingual shell. */
export default function Page() {
  return (
    <main>
      <h1>{messages.en.brand.name}</h1>
      {locales.map((locale) => (
        <p key={locale} lang={locale}>
          {messages[locale].brand.tagline}
        </p>
      ))}
    </main>
  );
}
