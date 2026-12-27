/** Shows every shared control for the browser tests. It is not part of the app and never ships. */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "react-aria-components";
import { Button } from "../../src/components/controls/button";
import { Checkbox } from "../../src/components/controls/checkbox";
import { Form } from "../../src/components/controls/form";
import { Menu } from "../../src/components/controls/menu";
import { Select } from "../../src/components/controls/select";
import { Switch } from "../../src/components/controls/switch";
import { Tabs } from "../../src/components/controls/tabs";
import { TextField } from "../../src/components/controls/text-field";
import { DestinationIcon } from "../../src/components/icons/destination-icon";
import { Loading, Skeleton } from "../../src/components/states/loading";
import { StateMessage } from "../../src/components/states/state-message";
import "../../src/components/tokens/tokens.css";
import { defaultLocale, isLocale } from "../../src/i18n/locales";
import { messages } from "../../src/i18n/messages";
import { OperationsParts } from "./operations";

const requested = new URLSearchParams(location.search).get("lang");
const locale = isLocale(requested) ? requested : defaultLocale;
const m = messages[locale];
document.documentElement.lang = locale;

type Outcome = "loading" | "content" | "empty" | "error";

function LoadingExample() {
  const [outcome, setOutcome] = useState<Outcome>("loading");
  const retry = (
    <Button variant="outline" onPress={() => setOutcome("loading")}>
      {m.action.tryAgain}
    </Button>
  );
  return (
    <section data-testid="loading">
      <Loading
        isLoading={outcome === "loading"}
        label={m.a11y.loadingContent}
        placeholder={<Skeleton height="7.5rem" />}
        slow={
          <>
            {m.state.slow}
            {retry}
          </>
        }
      >
        {outcome === "content" && (
          <div data-testid="content" style={{ height: "7.5rem", background: "var(--color-cream)" }}>
            {m.brand.tagline}
          </div>
        )}
        {outcome === "empty" && (
          <StateMessage
            kind="empty"
            title={m.state.noResultsTitle}
            message={m.state.noResultsMessage}
            actions={<Button variant="outline">{m.action.clearFilters}</Button>}
          />
        )}
        {outcome === "error" && (
          <StateMessage
            kind="error"
            title={m.error.timeout.title}
            message={m.error.timeout.message}
            actions={retry}
          />
        )}
      </Loading>
      {(["content", "empty", "error"] as const).map((next) => (
        <button key={next} type="button" onClick={() => setOutcome(next)}>
          show {next}
        </button>
      ))}
    </section>
  );
}

function MenuExample() {
  const [chosen, setChosen] = useState("");
  return (
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      {["start", "end"].map((side) => (
        <Menu
          key={side}
          trigger={
            <Button variant="outline" data-testid={`menu-${side}`}>
              {m.action.more}
            </Button>
          }
          items={[
            { id: "edit", label: m.action.edit, onAction: () => setChosen("edit") },
            { id: "publish", label: m.action.publish, isDisabled: true, onAction: () => setChosen("publish") },
            { id: "help", label: m.nav.helpCentre, icon: <DestinationIcon name="helpCentre" />, href: "#help" },
          ]}
        />
      ))}
      <output data-testid="chosen">{chosen}</output>
    </div>
  );
}

/** Labels are borrowed from other wording, because no real form exists yet. */
function FormExample() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sent, setSent] = useState("");
  return (
    <Form
      errors={errors}
      onSubmit={(event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
        const empty = ["name", "subject", "terms"].filter((name) => !values[name]);
        setErrors(Object.fromEntries(empty.map((name) => [name, m.form.required])));
        setSent(empty.length === 0 ? JSON.stringify(values) : "");
      }}
    >
      <TextField name="name" label={m.nav.students} help={m.state.emptyTitle} isRequired autoComplete="name" />
      <TextField name="notes" label={m.nav.digitalNotes} optional={m.form.optional} rows={3} />
      <Select
        name="subject"
        label={m.nav.courses}
        placeholder={m.action.select}
        isRequired
        options={[
          { id: "assignments", label: m.nav.assignments },
          { id: "flashcards", label: m.nav.flashcards },
        ]}
      />
      <Checkbox name="terms" value="yes" label={m.nav.notifications} isRequired />
      <Button type="submit" variant="primary">
        {m.action.submit}
      </Button>
      <output data-testid="sent">{sent}</output>
    </Form>
  );
}

function Gallery() {
  return (
    <main style={{ display: "grid", gap: "1.5rem", padding: "1rem", gridTemplateColumns: "minmax(0, 1fr)" }}>
      <h1 style={{ font: "var(--text-2xl) / var(--leading-heading) var(--font-display)" }}>{m.brand.name}</h1>
      <div>
        <Button variant="primary">{m.action.save}</Button> <Button variant="outline">{m.action.cancel}</Button>{" "}
        <Button>{m.action.viewAll}</Button> <Button isDisabled>{m.action.delete}</Button>
      </div>
      <div>
        <Switch>{m.nav.notifications}</Switch>
      </div>
      <Tabs
        label={m.nav.myCourses}
        items={[
          { id: "assignments", label: m.nav.assignments, content: m.state.emptyTitle },
          { id: "notes", label: m.nav.digitalNotes, content: m.state.noResultsTitle },
          { id: "live", label: m.nav.liveClasses, content: m.state.unavailableTitle, isDisabled: true },
          { id: "performance", label: m.nav.performance, content: m.state.loading },
        ]}
      />
      <MenuExample />
      <LoadingExample />
      <FormExample />
      <OperationsParts m={m} locale={locale} />
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nProvider locale={locale}>
    <Gallery />
  </I18nProvider>,
);
