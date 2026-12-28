"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { orderSchema } from "../../contracts/commerce";
import { linkedPagePath } from "../../contracts/routes";
import {
  openTicketRequestSchema,
  ticketMessageRequestSchema,
  ticketSchema,
  ticketsResponseSchema,
  ticketTopics,
  type Ticket,
  type TicketState,
} from "../../contracts/tickets";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import { shownDay, shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { mayHaveWorked, useRequest } from "../identity/use-request";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import styles from "./commerce.module.css";
import { OwnList, PageFrame, Said, Section, StateBadge } from "./parts";
import { TicketStars } from "../support/ticket-stars";
import { useFormDraft } from "./use-form-draft";

export const ticketLook = (state: TicketState, forStaff = false) =>
  state === (forStaff ? "open" : "answered") ? "wait" : undefined;

/** P09a, for the student. `?order=` comes from the order's page. */
export function TicketsPage() {
  const t = useTranslations("tickets");
  const locale = useLocale();
  const orderId = useSearchParams().get("order");
  if (!useWorkspaceViewer()) return null;
  return (
    <PageFrame title={t("title")} intro={t("intro")}>
      <details className={styles.fold} open={orderId !== null}>
        <summary>{t("new")}</summary>
        <NewTicket orderId={orderId} />
      </details>
      <OwnList path="/tickets" reply={ticketsResponseSchema} label={t("title")} empty={t("none")}>
        {(ticket) => (
          <li key={ticket.id} className={styles.item}>
            <Link href={linkedPagePath(locale, "ticket", { ticketId: ticket.id })} className={styles.name}>
              {ticket.subject}
            </Link>
            <p className={styles.row}>
              <StateBadge look={ticketLook(ticket.state)}>{t(`state.${ticket.state}`)}</StateBadge>
              <span className={styles.note}>
                {t("number", { number: ticket.number })} · {t(`topics.${ticket.topic}`)} ·{" "}
                {t("updated", { date: shownDay(locale, ticket.updatedAt) })}
              </span>
            </p>
          </li>
        )}
      </OwnList>
    </PageFrame>
  );
}

const nothingTyped = { topic: null as string | null, subject: "", message: "" };

function NewTicket({ orderId }: { orderId: string | null }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const request = useRequest();
  const draft = useFormDraft("newTicket", nothingTyped);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const open = async () => {
    const input = { ...draft.values, orderId };
    const parsed = openTicketRequestSchema.safeParse(input);
    if (!parsed.success) {
      return setErrors({
        ...fieldErrorWording(t, fieldErrorsOf(parsed.error, input)),
        ...(!input.topic && { topic: t("tickets.chooseTopic") }),
      });
    }
    setErrors({});
    const result = await request.send({ method: "POST", path: "/tickets", body: parsed.data, reply: ticketSchema, isKeyed: true });
    if (result?.ok) {
      draft.reset();
      router.push(linkedPagePath(locale, "ticket", { ticketId: result.data.id }));
    } else if (result?.failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
  };
  return (
    <div className={styles.stack}>
      <p>{t("tickets.newIntro")}</p>
      <p className={styles.note}>
        {t("tickets.privacy")}{" "}
        <Link href={linkedPagePath(locale, "policy", { policy: "privacy" })} target="_blank">
          {t("tickets.privacyPolicy")}
        </Link>
      </p>
      {orderId && <AboutOrder key={orderId} orderId={orderId} />}
      <SaveForm request={request} errors={errors} onSave={() => void open()} saveLabel={t("tickets.send")}>
        <Select
          name="topic"
          label={t("tickets.topic")}
          placeholder={t("tickets.chooseTopic")}
          options={ticketTopics.map((id) => ({ id, label: t(`tickets.topics.${id}`) }))}
          value={draft.values.topic}
          onChange={(key) => draft.change({ topic: key === null ? null : String(key) })}
        />
        <TextField
          name="subject"
          label={t("tickets.subject")}
          maxLength={150}
          value={draft.values.subject}
          onChange={(subject) => draft.change({ subject })}
        />
        <TextField
          name="message"
          label={t("tickets.message")}
          rows={6}
          maxLength={4000}
          value={draft.values.message}
          onChange={(message) => draft.change({ message })}
        />
      </SaveForm>
    </div>
  );
}

/** Left out if the order cannot be read. Sending the form then says so. */
function AboutOrder({ orderId }: { orderId: string }) {
  const t = useTranslations("tickets");
  const { data } = useOwn(withQuery(`/orders/${encodeURIComponent(orderId)}`, { locale: useLocale() }), orderSchema);
  return data && <p className={styles.name}>{t("aboutOrder", { number: data.number })}</p>;
}

export function TicketPage({ ticketId }: { ticketId: string }) {
  if (!useWorkspaceViewer()) return null;
  return <OneTicket ticketId={ticketId} />;
}

function OneTicket({ ticketId }: { ticketId: string }) {
  const t = useTranslations("tickets");
  const locale = useLocale();
  const path = `/tickets/${encodeURIComponent(ticketId)}` as const;
  const { data: ticket, failure, reload, set } = useOwn(path, ticketSchema);
  const [said, setSaid] = useState("");
  return (
    <PageFrame
      title={ticket?.subject ?? t("title")}
      back={{ href: linkedPagePath(locale, "tickets"), label: t("back") }}
      isLoading={!ticket && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {ticket && (
        <>
          <p className={styles.row}>
            <StateBadge look={ticketLook(ticket.state)}>{t(`state.${ticket.state}`)}</StateBadge>
            <span className={styles.note}>
              {t("number", { number: ticket.number })} · {t(`topics.${ticket.topic}`)}
            </span>
          </p>
          {ticket.order && (
            <p>
              <Link href={linkedPagePath(locale, "purchase", { orderId: ticket.order.id })}>
                {t("aboutOrder", { number: ticket.order.number })}
              </Link>
            </p>
          )}
          <Section title={t("messages")}>
            <ol className={styles.list}>
              {ticket.messages.map(({ id, at, from, text }) => (
                <li key={id} className={styles.message} data-from={from}>
                  <strong>{t(from === "support" ? "support" : "you")}</strong>
                  <span className={styles.note}>{shownMoment(locale, at)}</span>
                  <span className={styles.words}>{text}</span>
                </li>
              ))}
            </ol>
          </Section>
          <Said>{said}</Said>
          <Reply
            ticket={ticket}
            path={path}
            reload={reload}
            onDone={(next, message) => {
              set(next);
              setSaid(message);
            }}
          />
          <TicketStars key={ticket.id} ticket={ticket} />
        </>
      )}
    </PageFrame>
  );
}

type ReplyProps = { ticket: Ticket; path: `/${string}`; reload: () => Promise<void>; onDone: (ticket: Ticket, message: string) => void };

function Reply({ ticket, path, reload, onDone }: ReplyProps) {
  const t = useTranslations();
  const request = useRequest();
  const closing = useRequest();
  const draft = useFormDraft(`ticket/${ticket.id}`, { message: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const reply = async () => {
    const parsed = ticketMessageRequestSchema.safeParse(draft.values);
    if (!parsed.success) return setErrors(fieldErrorWording(t, fieldErrorsOf(parsed.error, draft.values)));
    setErrors({});
    const result = await request.send({ method: "POST", path: `${path}/messages`, body: parsed.data, reply: ticketSchema, isKeyed: true });
    if (result?.ok) {
      draft.reset();
      onDone(result.data, t("tickets.sent"));
    } else if (result && mayHaveWorked(result.failure)) void reload();
  };
  const close = async () => {
    const result = await closing.send({ method: "POST", path: `${path}/close`, reply: ticketSchema, isKeyed: true });
    if (result?.ok) onDone(result.data, t("tickets.closed"));
    else if (result) void reload();
  };
  return (
    <>
      {ticket.state === "closed" && <p className={styles.note}>{t("tickets.closedNote")}</p>}
      <SaveForm request={request} errors={errors} onSave={() => void reply()} saveLabel={t("tickets.send")}>
        <TextField
          name="message"
          label={t("tickets.reply")}
          help={t("tickets.newIntro")}
          rows={5}
          maxLength={4000}
          value={draft.values.message}
          onChange={(message) => draft.change({ message })}
        />
      </SaveForm>
      <FormProblem failure={closing.failure} waitSeconds={closing.waitSeconds} />
      {ticket.state !== "closed" && (
        <div>
          <Button variant="outline" isBusy={closing.isPending} onPress={() => void close()}>
            {t("tickets.close")}
          </Button>
        </div>
      )}
    </>
  );
}
