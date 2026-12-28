"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import type { faqTopics } from "../../contracts/publishing";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { ticketFromChatRequestSchema, type HelpTopic } from "../../contracts/assistant";
import { ticketSchema } from "../../contracts/tickets";
import type { Locale } from "../../i18n/locales";
import { SaveForm } from "../account/save-form";
import { Button } from "../controls/button";
import { CheckboxGroup } from "../controls/checkbox-group";
import { TextField } from "../controls/text-field";
import { atSignOut } from "../identity/drafts";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { withNext } from "../identity/place";
import { useResource, viewerResource } from "../identity/resource";
import { isReady } from "../identity/session-return";
import { createStore, useStore } from "../identity/store";
import { useRequest, type WriteRequest } from "../identity/use-request";
import { SupportHours } from "../support/support-hours";
import { Articles } from "./articles";
import styles from "./help.module.css";

type Topic = {
  /** The help articles below the answer. All of them, with a search, when it is left out. */
  articles?: (typeof faqTopics)[number];
  /** Its name in the request for a ticket. */
  ticket: HelpTopic;
  href: (locale: Locale) => string;
};

const topics = {
  enrolling: { articles: "courses", ticket: "enrol", href: (locale) => destinationPath(locale, "public", "courses") },
  findingLessons: { articles: "learning", ticket: "findLessons", href: (locale) => destinationPath(locale, "student", "myCourses") },
  notes: { articles: "learning", ticket: "notes", href: (locale) => destinationPath(locale, "student", "digitalNotes") },
  payment: { articles: "payments", ticket: "payment", href: (locale) => destinationPath(locale, "student", "purchases") },
  refund: { articles: "payments", ticket: "refund", href: (locale) => destinationPath(locale, "student", "purchases") },
  moreHelp: { ticket: "moreHelp", href: (locale) => linkedPagePath(locale, "help") },
} as const satisfies Record<string, Topic>;
type TopicKey = keyof typeof topics;
const topicKeys = Object.keys(topics) as TopicKey[];

/** In memory only. It stays while the person moves between pages or changes the language, until they sign out. */
const chat = createStore({ isOpen: false, topic: null as TopicKey | null, read: [] as readonly TopicKey[] });
const question = createStore({ subject: "", message: "", history: [] as readonly TopicKey[] });
const sentTicket = createStore<{ id: string; number: string } | null>(null);
for (const store of [chat, question, sentTicket]) atSignOut(store.reset);

/** Pages where nothing may stand between the person and what they do: paying, a test, and a game. */
const quietPages = [/^\/[^/]+\/checkout(\/|$)/, /^\/[^/]+\/student\/attempts\/[^/]+\/?$/, /^\/[^/]+\/student\/daily-game\/[^/]+\/?$/];

/** Six topics with prepared answers, the help articles, and always the way to a person. It uses no AI. */
export function HelpChat() {
  const t = useTranslations("helpChat");
  const path = usePathname();
  const { isOpen, topic } = useStore(chat);
  // Kept here, so that sending again after a lost reply is the same request, also when the panel was closed in between.
  const request = useRequest();
  if (quietPages.some((page) => page.test(path))) return null;
  const set = (part: Partial<typeof chat.initial>) => chat.set({ ...chat.get(), ...part });
  return (
    <div className={styles.launcher}>
      <Button aria-haspopup="dialog" aria-expanded={isOpen} onPress={() => set({ isOpen: true })}>
        {t("open")}
      </Button>
      <ModalOverlay isOpen={isOpen} onOpenChange={(open) => set({ isOpen: open })} isDismissable className={styles.overlay!}>
        <Modal className={styles.panel!}>
          <Dialog className={styles.dialog!}>
            <div className={styles.head}>
              <Heading slot="title" level={2}>
                {t("title")}
              </Heading>
              <CloseButton onPress={() => set({ isOpen: false })} />
            </div>
            <p className={styles.note}>{t("prepared")}</p>
            {topic ? (
              <OneTopic key={topic} topic={topic} request={request} onBack={() => set({ topic: null })} onLeave={() => set({ isOpen: false })} />
            ) : (
              <ul aria-label={t("topicsLabel")} className={styles.topics}>
                {topicKeys.map((key) => (
                  <li key={key}>
                    <Button variant="outline" onPress={() => set({ topic: key, read: [...chat.get().read.filter((other) => other !== key), key] })}>
                      {t(`topics.${key}`)}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>
    </div>
  );
}

function CloseButton({ onPress }: { onPress: () => void }) {
  const t = useTranslations("action");
  return <Button onPress={onPress}>{t("close")}</Button>;
}

type OneTopicProps = { topic: TopicKey; request: WriteRequest; onBack: () => void; onLeave: () => void };

function OneTopic({ topic, request, onBack, onLeave }: OneTopicProps) {
  const t = useTranslations("helpChat");
  const locale = useLocale();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const { articles, href }: Topic = topics[topic];
  return (
    <>
      <div>
        <Button onPress={onBack}>{t("back")}</Button>
      </div>
      <h3 ref={heading} tabIndex={-1}>
        {t(`topics.${topic}`)}
      </h3>
      <p>{t(`answers.${topic}`)}</p>
      <p>
        <Link href={href(locale)} onClick={onLeave}>
          {t(`links.${topic}`)}
        </Link>
      </p>
      <section aria-label={t("articles")} className={styles.articles}>
        <h3>{t("articles")}</h3>
        <Articles {...(articles ? { topic: articles } : { hasSearch: true })} />
      </section>
      <section aria-label={t("person")} className={styles.person}>
        <h3>{t("person")}</h3>
        <SupportHours />
        <Person topic={topic} request={request} onLeave={onLeave} />
      </section>
    </>
  );
}

/** A ticket for a student. Everyone else gets the other ways to reach the team. */
function Person({ topic, request, onLeave }: Omit<OneTopicProps, "onBack">) {
  const t = useTranslations("helpChat");
  const signIn = useTranslations("action")("signIn");
  const locale = useLocale();
  const path = usePathname();
  const viewer = useResource(viewerResource).data?.viewer;
  if (isReady(viewer) && viewer.workspaces.includes("student")) return <TicketForm topic={topic} request={request} onLeave={onLeave} />;
  return (
    <>
      <p>{t(isReady(viewer) ? "staff" : "signedOut")}</p>
      <p className={styles.row}>
        <Link href={destinationPath(locale, "public", "contact")} onClick={onLeave}>
          {t("contact")}
        </Link>
        {!isReady(viewer) && (
          <Link href={withNext(linkedPagePath(locale, "signIn"), path)} onClick={onLeave}>
            {signIn}
          </Link>
        )}
      </p>
    </>
  );
}

function TicketForm({ topic, request, onLeave }: Omit<OneTopicProps, "onBack">) {
  const t = useTranslations();
  const locale = useLocale();
  const values = useStore(question);
  const { read } = useStore(chat);
  const sent = useStore(sentTicket);
  const line = useRef<HTMLParagraphElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (sent) line.current?.focus();
  }, [sent]);

  const send = async () => {
    const { subject, message, history } = question.get();
    const chosen = read.filter((key) => history.includes(key));
    const input = {
      topic: topics[topic].ticket,
      subject,
      message,
      history: chosen.flatMap((key) => [
        { from: "student" as const, text: t(`helpChat.topics.${key}`) },
        { from: "help" as const, text: t(`helpChat.answers.${key}`) },
      ]),
    };
    const parsed = ticketFromChatRequestSchema.safeParse(input);
    if (!parsed.success) return setErrors(fieldErrorWording(t, fieldErrorsOf(parsed.error, input)));
    setErrors({});
    const result = await request.send({ method: "POST", path: "/help-chats/ticket", body: parsed.data, reply: ticketSchema, isKeyed: true });
    if (result?.ok) {
      question.reset();
      sentTicket.set({ id: result.data.id, number: result.data.number });
    } else if (result?.failure.code === "VALIDATION_FAILED") setErrors(fieldErrorWording(t, result.failure.fields));
  };
  if (sent) {
    return (
      <>
        <p ref={line} role="status" tabIndex={-1}>
          {t("helpChat.sent", { number: sent.number })}
        </p>
        <div className={styles.row}>
          <Link href={linkedPagePath(locale, "ticket", { ticketId: sent.id })} onClick={onLeave}>
            {t("helpChat.openTicket")}
          </Link>
          <Button variant="outline" onPress={sentTicket.reset}>
            {t("helpChat.another")}
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <p>{t("helpChat.personIntro")}</p>
      <SaveForm request={request} errors={errors} onSave={() => void send()} saveLabel={t("helpChat.send")}>
        <TextField name="subject" label={t("helpChat.subject")} maxLength={150} value={values.subject} onChange={(subject) => question.set({ ...question.get(), subject })} />
        <TextField
          name="message"
          label={t("helpChat.message")}
          help={t("helpChat.messageHelp")}
          rows={5}
          maxLength={4000}
          value={values.message}
          onChange={(message) => question.set({ ...question.get(), message })}
        />
        <CheckboxGroup
          label={t("helpChat.history")}
          help={t("helpChat.historyHelp")}
          options={read.map((id) => ({ id, label: t(`helpChat.topics.${id}`) }))}
          value={[...values.history]}
          onChange={(history) => question.set({ ...question.get(), history: read.filter((key) => history.includes(key)) })}
        />
      </SaveForm>
    </>
  );
}
