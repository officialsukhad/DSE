"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  askTutorResponseSchema,
  conversationSchema,
  conversationsResponseSchema,
  tutorLanguages,
  tutorPlaceSchema,
  tutorStyles,
  type AssistantOptions,
  type Conversation,
} from "../../contracts/assistant";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Confirm, OwnList, PageFrame, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { useStudentSubjects } from "../learning/use-student-subjects";
import { cleanWords } from "../learning/words";
import { useDraft } from "../publishing/use-draft";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { AiNotice, mayAsk } from "./ai-notice";
import type { TutorPlace } from "./ask-ai";
import { aiTimeoutSeconds, assistantResource, useAssistant } from "./assistant";
import { Messages } from "./tutor-messages";

/** P25a. Questions about the student's own courses, answered by AI from their material. */
export function AiTutorPage() {
  return useWorkspaceViewer() ? <Tutor /> : null;
}

function Tutor() {
  const t = useTranslations("aiTutor");
  const locale = useLocale();
  const { data, failure } = useAssistant();
  // An open test on another device, or a limit that was reached there, changes what this page may do.
  useEffect(() => {
    void assistantResource.load();
  }, []);
  const isOff = data?.tutor.state === "off";
  return (
    <PageFrame title={t("title")} intro={t("intro")} isLoading={!data && !failure} failure={data ? null : failure} onRetry={() => void assistantResource.load()}>
      {data && isOff && (
        <StateMessage
          kind="unavailable"
          title={t("off")}
          message={t("offHelp")}
          actions={
            <>
              <Link href={destinationPath(locale, "student", "community")}>{t("toCommunity")}</Link>
              <Link href={destinationPath(locale, "student", "helpCentre")}>{t("toHelp")}</Link>
            </>
          }
        />
      )}
      {data && !isOff && (
        <>
          <AiNotice options={data} use="tutor" />
          <Chosen options={data} />
        </>
      )}
    </PageFrame>
  );
}

/** What the address asks for. Anything in it that is not an identifier is left out. */
function placeIn(params: URLSearchParams): TutorPlace | null {
  const number = (name: string) => (/^\d{1,6}$/.test(params.get(name) ?? "") ? Number(params.get(name)) : null);
  const asked = params.has("lesson")
    ? { kind: "lesson", courseId: params.get("course"), lessonId: params.get("lesson"), atSeconds: number("at") }
    : params.has("document")
      ? { kind: "document", documentId: params.get("document"), page: number("page") || null }
      : params.has("mistake")
        ? { kind: "mistake", mistakeId: params.get("mistake") }
        : null;
  return tutorPlaceSchema.safeParse(asked).data ?? null;
}

function Chosen({ options }: { options: AssistantOptions }) {
  const t = useTranslations("aiTutor");
  const locale = useLocale();
  const params = useSearchParams();
  const conversationId = params.get("conversation");
  const page = destinationPath(locale, "student", "aiTutor");
  if (conversationId) {
    return (
      <>
        <p>
          <Link href={page}>{t("toStart")}</Link>
        </p>
        <OpenConversation key={conversationId} id={conversationId} options={options} />
      </>
    );
  }
  const place = placeIn(new URLSearchParams(params));
  return (
    <>
      <Section title={t("newQuestion")}>
        <NewConversation key={JSON.stringify(place)} from={place} options={options} />
      </Section>
      <Section title={t("earlier")}>
        <p className={commerce.note}>{t("earlierHelp")}</p>
        <OwnList path={withQuery("/ai-conversations", { locale })} reply={conversationsResponseSchema} label={t("earlier")} empty={<p className={commerce.note}>{t("noEarlier")}</p>}>
          {({ id, title, updatedAt }) => (
            <li key={id} className={commerce.item}>
              <Link href={`${page}?conversation=${encodeURIComponent(id)}`} className={commerce.name}>
                {title}
              </Link>
              <span className={commerce.note}>{shownMoment(locale, updatedAt)}</span>
            </li>
          )}
        </OwnList>
      </Section>
    </>
  );
}

function NewConversation({ from, options }: { from: TutorPlace | null; options: AssistantOptions }) {
  const t = useTranslations("aiTutor");
  const locale = useLocale();
  const router = useRouter();
  const subjects = useStudentSubjects();
  const page = destinationPath(locale, "student", "aiTutor");
  const kept = useDraft(`ai place ${JSON.stringify(from)}`, 0, { subject: "", conversation: null as { id: string; place: string } | null });
  const start = useRequest();
  const { subject } = kept.form;
  const place: TutorPlace | null = from ?? (subject ? { kind: "subject", subject } : null);
  const [isMissing, setIsMissing] = useState(false);
  /** The same place keeps its identifier, so trying again makes no second conversation. */
  const open = async () => {
    setIsMissing(!place);
    if (!place) return null;
    const about = JSON.stringify(place);
    const conversation = kept.form.conversation?.place === about ? kept.form.conversation : { id: crypto.randomUUID() as string, place: about };
    kept.change({ conversation });
    const result = await start.send({ method: "POST", path: withQuery("/ai-conversations", { locale }), body: { id: conversation.id, place }, isKeyed: true });
    if (result && !result.ok) void assistantResource.load();
    return result?.ok ? conversation.id : null;
  };
  return (
    <>
      {from ? (
        <p className={commerce.row}>
          <span>{t(`about.${from.kind}`)}</span>
          <Link href={page}>{t("aboutOther")}</Link>
        </p>
      ) : (
        <div className={commerce.filters}>
          <Select label={t("subject")} placeholder={t("chooseSubject")} options={subjects} value={subject || null} onChange={(id) => kept.change({ subject: String(id) })} />
        </div>
      )}
      {isMissing && !place && <p role="alert">{t("subjectFirst")}</p>}
      <FormProblem failure={start.failure} waitSeconds={start.waitSeconds} />
      <AskForm
        item={`ai question ${JSON.stringify(from)}`}
        options={options}
        open={open}
        onAnswered={(id) => {
          kept.drop();
          router.push(`${page}?conversation=${encodeURIComponent(id)}`);
        }}
      />
    </>
  );
}

function OpenConversation({ id, options }: { id: string; options: AssistantOptions }) {
  const t = useTranslations("aiTutor");
  const locale = useLocale();
  const router = useRouter();
  const path = `/ai-conversations/${encodeURIComponent(id)}` as const;
  const { data, failure, reload, set } = useOwn(withQuery(path, { locale }), conversationSchema);
  const remove = useRequest();
  if (failure && !data) {
    return failure.code === "NOT_FOUND" ? (
      <StateMessage kind="unavailable" title={t("gone")} message={t("goneHelp")} />
    ) : (
      <>
        <FormProblem failure={failure} waitSeconds={0} />
        <div>
          <Button variant="outline" onPress={() => void reload()}>
            {t("again")}
          </Button>
        </div>
      </>
    );
  }
  if (!data) return <p role="status" data-loading="">{t("loading")}</p>;
  const change = (messages: Conversation["messages"]) => set({ ...data, messages: messages.slice(-100) });
  return (
    <>
      <Section title={data.title}>
        <Messages conversation={data} onChanged={change} />
      </Section>
      <Section title={t("askMore")}>
        <AskForm item={`ai question ${id}`} options={options} open={() => Promise.resolve(id)} onAnswered={(_, messages) => change([...data.messages.filter((old) => !messages.some((one) => one.id === old.id)), ...messages])} />
      </Section>
      <FormProblem failure={remove.failure} waitSeconds={remove.waitSeconds} />
      <div>
        <Confirm
          label={t("delete")}
          question={t("deleteQuestion")}
          yes={t("deleteYes")}
          no={t("deleteNo")}
          isBusy={remove.isPending}
          onYes={() =>
            void remove.send({ method: "DELETE", path }).then((result) => {
              if (result?.ok || result?.failure.code === "NOT_FOUND") router.push(destinationPath(locale, "student", "aiTutor"));
            })
          }
        />
      </div>
    </>
  );
}

type Asked = { id: string; text: string; style: (typeof tutorStyles)[number]; language: (typeof tutorLanguages)[number] };
type AskFormProps = {
  /** What is typed is kept under this name until it is answered. */
  item: string;
  options: AssistantOptions;
  /** The conversation to ask in. Null when it could not be opened. */
  open: () => Promise<string | null>;
  onAnswered: (conversationId: string, messages: Conversation["messages"]) => void;
};

function AskForm({ item, options, open, onAnswered }: AskFormProps) {
  const t = useTranslations("aiTutor");
  const all = useTranslations();
  const locale = useLocale();
  const { send, failure, waitSeconds } = useRequest();
  const work = useDraft(item, 0, { text: "", style: "explain" as Asked["style"], language: locale as Asked["language"], asked: null as Asked | null });
  const { form, change } = work;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isAsking, setIsAsking] = useState(false);
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (isAsking) line.current?.focus();
  }, [isAsking]);
  const ask = async () => {
    const text = cleanWords(form.text);
    setErrors(text ? {} : { text: all("form.required") });
    if (!text) return;
    const { style, language } = form;
    const isSame = form.asked?.text === text && form.asked.style === style && form.asked.language === language;
    // The same question keeps its identifier, so asking again after a lost reply is answered once.
    const asked = isSame ? form.asked! : { id: crypto.randomUUID() as string, text, style, language };
    change({ asked });
    setIsAsking(true);
    const conversationId = await open();
    const result = conversationId && (await send({ method: "POST", path: withQuery(`/ai-conversations/${encodeURIComponent(conversationId)}/messages`, { locale }), body: asked, reply: askTutorResponseSchema, isKeyed: true, timeoutSeconds: aiTimeoutSeconds }));
    setIsAsking(false);
    if (!result) return;
    if (!result.ok) return void assistantResource.load();
    work.drop();
    assistantResource.set(result.data.options);
    onAnswered(conversationId, result.data.messages);
  };
  if (isAsking) {
    return (
      <div className={commerce.box}>
        <p className={commerce.words}>{form.text}</p>
        <p ref={line} tabIndex={-1} role="status">
          {t("writing")}
        </p>
      </div>
    );
  }
  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {failure && <p className={commerce.note}>{t("notCounted")}</p>}
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
      >
        <TextField name="text" rows={4} maxLength={2000} label={t("question")} help={t("questionHelp")} value={form.text} onChange={(text) => change({ text })} />
        <div className={commerce.fields}>
          <Select label={t("style")} placeholder={t("style")} options={tutorStyles.map((id) => ({ id, label: t(`styles.${id}`) }))} value={form.style} onChange={(id) => change({ style: id as Asked["style"] })} />
          <Select label={t("language")} placeholder={t("language")} options={tutorLanguages.map((id) => ({ id, label: t(`languages.${id}`) }))} value={form.language} onChange={(id) => change({ language: id as Asked["language"] })} />
        </div>
        {form.style === "essayAdvice" && <p className={commerce.note}>{t("essayHelp")}</p>}
        <div>
          <Button type="submit" variant="primary" isDisabled={waitSeconds > 0 || !mayAsk(options, "tutor")}>
            {t("send")}
          </Button>
        </div>
      </Form>
    </>
  );
}
