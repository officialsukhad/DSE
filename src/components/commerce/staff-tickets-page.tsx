"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import {
  managedTicketSchema,
  managedTicketsResponseSchema,
  parentCallRequestSchema,
  parentContactViewSchema,
  staffMessageRequestSchema,
  ticketStates,
  ticketTopics,
  type ManagedTicket,
  type ParentContactView,
  type TicketAction,
} from "../../contracts/tickets";
import type { Locale } from "../../i18n/locales";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import { shownDay, shownLastDay, shownList, shownMoment } from "../catalogue/format";
import { Button } from "../controls/button";
import { Tabs } from "../controls/tabs";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { mayHaveWorked, useRequest } from "../identity/use-request";
import { LearnerLink } from "../learners/learner-link";
import { shownIn } from "../publishing/form-values";
import { ticketCaseSchema } from "../../contracts/support-desk";
import { NeedsPermission } from "../publishing/staff-frame";
import { ReplyTemplates, StartFromTemplate } from "../support/reply-templates";
import { CasePanel } from "../support/ticket-case";
import { WorkList } from "../support/work-list";
import styles from "./commerce.module.css";
import { shownCents } from "./money";
import { PageFrame, Said, Section, StateBadge } from "./parts";
import { StaffList } from "./staff-list";
import { ticketLook } from "./tickets-page";
import { useFormDraft } from "./use-form-draft";

export type SupportWorkspace = "support" | "admin";

const ticketPath = (locale: Locale, workspace: SupportWorkspace, ticketId: string) =>
  linkedPagePath(locale, workspace === "admin" ? "adminTicket" : "supportTicket", { ticketId });

/** P30b. Three views of the same work: every ticket with a search, the work list, and the texts to start from. */
export function StaffTicketsPage({ workspace }: { workspace: SupportWorkspace }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["ticket.view"]}>
      <PageFrame title={t("staffTickets.title")} intro={t("staffTickets.intro")} isWide>
        <Tabs
          label={t("supportDesk.views")}
          items={[
            { id: "all", label: t("supportDesk.allTickets"), content: <div className={styles.stack}><AllTickets workspace={workspace} /></div> },
            { id: "work", label: t("supportDesk.workList"), content: <div className={styles.stack}><WorkList hrefOf={(id) => ticketPath(locale, workspace, id)} /></div> },
            { id: "templates", label: t("supportDesk.templates"), content: <ReplyTemplates /> },
          ]}
        />
      </PageFrame>
    </NeedsPermission>
  );
}

function AllTickets({ workspace }: { workspace: SupportWorkspace }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
        <StaffList
          path="/managed-tickets"
          reply={managedTicketsResponseSchema}
          label={t("staffOrders.list")}
          empty={t("staffTickets.none")}
          searchHelp={t("staffTickets.searchHelp")}
          choices={[
            {
              key: "state",
              label: t("staffOrders.state"),
              options: ticketStates.map((id) => ({ id, label: t(`tickets.state.${id}`) })),
            },
            {
              key: "assigned",
              label: t("staffTickets.who"),
              options: [
                { id: "me", label: t("staffTickets.me") },
                { id: "nobody", label: t("staffTickets.nobody") },
              ],
            },
            {
              key: "topic",
              label: t("staffTickets.topic"),
              options: ticketTopics.map((id) => ({ id, label: t(`tickets.topics.${id}`) })),
            },
          ]}
        >
          {(ticket) => (
            <li key={ticket.id} className={styles.item}>
              <Link href={ticketPath(locale, workspace, ticket.id)} className={styles.name}>
                {ticket.subject}
              </Link>
              <p className={styles.row}>
                <StateBadge look={ticketLook(ticket.state, true)}>{t(`tickets.state.${ticket.state}`)}</StateBadge>
                <span className={styles.note}>
                  {t("tickets.number", { number: ticket.number })} · {t(`tickets.topics.${ticket.topic}`)} ·{" "}
                  {t("tickets.updated", { date: shownMoment(locale, ticket.updatedAt) })}
                </span>
              </p>
              <p className={styles.note}>
                <TakenBy assignee={ticket.assignee} />
              </p>
            </li>
          )}
        </StaffList>
  );
}

function TakenBy({ assignee }: Pick<ManagedTicket, "assignee">) {
  const t = useTranslations("staffTickets");
  if (!assignee) return t("notTaken");
  return assignee.isMe ? t("takenByMe") : t("takenBy", { name: assignee.name });
}

type PageProps = { ticketId: string; workspace: SupportWorkspace };

export function StaffTicketPage(props: PageProps) {
  return (
    <NeedsPermission anyOf={["ticket.view"]}>
      <StaffTicket {...props} />
    </NeedsPermission>
  );
}

function StaffTicket({ ticketId, workspace }: PageProps) {
  const t = useTranslations();
  const locale = useLocale();
  const path = `/managed-tickets/${encodeURIComponent(ticketId)}` as const;
  const { data: ticket, failure, reload, set } = useOwn(path, managedTicketSchema);
  const own = useOwn(`${path}/case`, ticketCaseSchema);
  const [said, setSaid] = useState("");
  const done = (next: ManagedTicket, message: string) => {
    set(next);
    setSaid(message);
    void own.reload();
  };
  const readAgain = async () => {
    await Promise.all([reload(), own.reload()]);
  };
  const isMine = ticket?.assignee?.isMe === true && ticket.canReply && ticket.state !== "closed";
  return (
    <PageFrame
      title={ticket?.subject ?? t("staffTickets.title")}
      back={{ href: destinationPath(locale, workspace, "supportTickets"), label: t("tickets.back") }}
      isWide
      isLoading={!ticket && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {ticket && (
        <div className={styles.columns}>
          <div className={styles.stack}>
            <p className={styles.row}>
              <StateBadge look={ticketLook(ticket.state, true)}>{t(`tickets.state.${ticket.state}`)}</StateBadge>
              <span className={styles.note}>
                {t("tickets.number", { number: ticket.number })} · {t(`tickets.topics.${ticket.topic}`)}
              </span>
            </p>
            <p>
              <TakenBy assignee={ticket.assignee} />
            </p>
            <Said>{said}</Said>
            <Actions ticket={ticket} path={path} reload={readAgain} onDone={done} />
            <Section title={t("tickets.messages")}>
              <ol className={styles.list}>
                {ticket.messages.map(({ id, at, from, byName, text }) => (
                  <li key={id} className={styles.message} data-from={from}>
                    <strong>{t(from === "note" ? "staffTickets.note" : from === "support" ? "tickets.support" : "staffTickets.student")}</strong>
                    <span className={styles.note}>
                      {shownMoment(locale, at)}
                      {byName && ` · ${byName}`}
                    </span>
                    <span className={styles.words}>{text}</span>
                  </li>
                ))}
              </ol>
            </Section>
            {ticket.canReply && <Write ticket={ticket} path={path} reload={readAgain} onDone={done} />}
          </div>
          <div className={styles.stack}>
            <CasePanel
              own={own}
              onDone={(message) => {
                setSaid(message);
                void readAgain();
              }}
              onOutdated={() => void readAgain()}
            />
            <Context context={ticket.context} workspace={workspace} />
            {isMine && <Parent key={ticket.id} ticket={ticket} path={path} onDone={done} />}
          </div>
        </div>
      )}
    </PageFrame>
  );
}

type TicketPartProps = {
  ticket: ManagedTicket;
  path: `/${string}`;
  reload: () => Promise<void>;
  onDone: (ticket: ManagedTicket, message: string) => void;
};

function Actions({ ticket, path, reload, onDone }: TicketPartProps) {
  const t = useTranslations("staffTickets");
  const { send, isPending, failure, waitSeconds } = useRequest();
  const act = async (action: TicketAction) => {
    const result = await send({
      method: "POST",
      path: `${path}/actions`,
      body: { action, version: ticket.version },
      reply: managedTicketSchema,
      isKeyed: true,
    });
    if (result?.ok) onDone(result.data, t(`done.${action}`));
    else if (result) void reload();
  };
  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {ticket.actions.length > 0 && (
        <div className={styles.row}>
          {ticket.actions.map((action) => (
            <Button key={action} variant={action === "take" ? "primary" : "outline"} isBusy={isPending} onPress={() => void act(action)}>
              {t(action)}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}

/** Two forms that look and read differently, so that a private note is never sent as an answer by mistake. */
function Write(props: TicketPartProps) {
  const t = useTranslations("staffTickets");
  return (
    <Tabs
      label={t("replyTo")}
      items={[
        { id: "reply", label: t("replyTo"), content: <WriteForm key="reply" kind="reply" {...props} /> },
        { id: "note", label: t("writeNote"), content: <WriteForm key="note" kind="note" {...props} /> },
      ]}
    />
  );
}

function WriteForm({ kind, ticket, path, reload, onDone }: TicketPartProps & { kind: "reply" | "note" }) {
  const t = useTranslations();
  const request = useRequest();
  const draft = useFormDraft(`${kind}/${ticket.id}`, { message: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const isReply = kind === "reply";
  const write = async () => {
    const parsed = staffMessageRequestSchema.safeParse({ kind, message: draft.values.message });
    if (!parsed.success) return setErrors({ message: t("form.required") });
    setErrors({});
    const result = await request.send({
      method: "POST",
      path: `${path}/messages`,
      body: parsed.data,
      reply: managedTicketSchema,
      isKeyed: true,
    });
    if (result?.ok) {
      draft.reset();
      onDone(result.data, t(isReply ? "staffTickets.sentReply" : "staffTickets.savedNote"));
    } else if (result && (result.failure.code === "ACTION_FORBIDDEN" || mayHaveWorked(result.failure))) void reload();
  };
  return (
    <div className={styles.stack}>
      {isReply && <p className={styles.note}>{t("staffTickets.moneyRule")}</p>}
      {isReply && <StartFromTemplate onChoose={(text) => draft.change({ message: [draft.values.message.trimEnd(), text].filter(Boolean).join("\n\n") })} />}
      <SaveForm
        request={request}
        errors={errors}
        onSave={() => void write()}
        saveLabel={t(isReply ? "staffTickets.sendReply" : "staffTickets.saveNote")}
      >
        <TextField
          name="message"
          label={t(isReply ? "staffTickets.replyTo" : "staffTickets.writeNote")}
          rows={6}
          maxLength={4000}
          value={draft.values.message}
          onChange={(message) => draft.change({ message })}
        />
      </SaveForm>
    </div>
  );
}

function Context({ context, workspace }: Pick<ManagedTicket, "context"> & { workspace: SupportWorkspace }) {
  const t = useTranslations();
  const locale = useLocale();
  if (!context) {
    return (
      <Section title={t("staffTickets.context")}>
        <p className={styles.note}>{t("staffTickets.takeToSee")}</p>
      </Section>
    );
  }
  const { student, order, access } = context;
  return (
    <>
      <Section title={t("staffTickets.context")}>
        <p>
          <LearnerLink student={student} workspace={workspace} />
          <br />
          {student.email}
        </p>
      </Section>
      <Section title={t("staffTickets.order")}>
        {order ? (
          <div className={styles.item}>
            <div className={styles.itemHead}>
              <span className={styles.name}>{order.number}</span>
              <span className={styles.amount}>{shownCents(locale, order.totalCents)}</span>
            </div>
            <p>{shownList(locale, order.titles.map((title) => shownIn(locale, title)))}</p>
            <p className={styles.note}>
              {t(`orders.state.${order.state}`)} · {t("staffOrders.created", { date: shownDay(locale, order.createdAt) })}
              {order.refundedCents > 0 && ` · ${t("staffOrders.paidBack", { price: shownCents(locale, order.refundedCents) })}`}
            </p>
          </div>
        ) : (
          <p className={styles.note}>{t("staffTickets.noOrder")}</p>
        )}
      </Section>
      <Section title={t("staffTickets.access")}>
        {access.length === 0 && <p className={styles.note}>{t("staffTickets.noAccess")}</p>}
        <ul className={styles.plain}>
          {access.map(({ title, state, startsAt, endsAt }, index) => (
            <li key={index}>
              {shownIn(locale, title)} · {t(`staffOrders.accessState.${state}`)}{" "}
              <span className={styles.note}>
                ({shownDay(locale, startsAt)} – {shownLastDay(locale, endsAt)})
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/** Nothing is read until it is asked for, because each look is recorded. */
function Parent({ ticket, path, onDone }: Omit<TicketPartProps, "reload">) {
  const t = useTranslations();
  const locale = useLocale();
  const looking = useRequest();
  const saving = useRequest();
  const [contact, setContact] = useState<ParentContactView | null>(null);
  const draft = useFormDraft(`parentCall/${ticket.id}`, { summary: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const look = async () => {
    const result = await looking.send({ method: "POST", path: `${path}/parent-contact`, reply: parentContactViewSchema, isKeyed: true });
    if (result?.ok) setContact(result.data);
  };
  const save = async () => {
    const parsed = parentCallRequestSchema.safeParse(draft.values);
    if (!parsed.success) return setErrors({ summary: t("form.required") });
    setErrors({});
    const result = await saving.send({
      method: "POST",
      path: `${path}/parent-calls`,
      body: parsed.data,
      reply: managedTicketSchema,
      isKeyed: true,
    });
    if (!result?.ok) return;
    draft.reset();
    setContact(null);
    onDone(result.data, t("staffTickets.callSaved"));
  };
  return (
    <Section title={t("staffTickets.parent")}>
      <p className={styles.note}>{t("staffTickets.parentIntro")}</p>
      <FormProblem failure={looking.failure} waitSeconds={looking.waitSeconds} />
      {!contact && (
        <div>
          <Button variant="outline" isBusy={looking.isPending} onPress={() => void look()}>
            {t("staffTickets.showParent")}
          </Button>
        </div>
      )}
      <div role="status" className={styles.stack}>
        {contact?.state === "none" && <p>{t("staffTickets.parentNone")}</p>}
        {contact?.state === "tooNew" && <p>{t("staffTickets.parentTooNew", { date: shownMoment(locale, contact.usableFrom) })}</p>}
        {contact?.state === "usable" && (
          <p>
            <span className={styles.name}>{contact.name}</span>
            <br />
            <a href={`tel:${contact.phone}`}>{contact.phone}</a>
          </p>
        )}
      </div>
      {contact?.state === "usable" && (
        <>
          <p className={`${styles.box} ${styles.warning}`}>{t("staffTickets.parentRules")}</p>
          <SaveForm request={saving} errors={errors} onSave={() => void save()} saveLabel={t("staffTickets.saveCall")}>
            <TextField
              name="summary"
              label={t("staffTickets.parentCall")}
              help={t("staffTickets.callHelp")}
              rows={4}
              maxLength={4000}
              value={draft.values.summary}
              onChange={(summary) => draft.change({ summary })}
            />
          </SaveForm>
        </>
      )}
    </Section>
  );
}
