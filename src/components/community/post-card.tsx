"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { editPostRequestSchema, postHistoryResponseSchema, reportPostRequestSchema, reportReasons, type CommunityProfile, type Post, type Thread } from "../../contracts/community";
import { linkedPagePath } from "../../contracts/routes";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { OwnList, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { HoldButton } from "../controls/hold-button";
import { Menu } from "../controls/menu";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { KeptForm } from "../learning/kept-form";
import { cleanWords } from "../learning/words";
import { Action } from "../operations/action";
import { errorsOfInput, errorsOfReply } from "../operations/errors";
import { useDraft } from "../publishing/use-draft";
import styles from "./community.module.css";
import { PostText } from "./post-text";
import { MayWrite } from "./profile-form";
import { ReplyForm } from "./reply-form";
import { oneTagError, tagsOf } from "./thread-form";

type PostCardProps = {
  post: Post;
  thread: Thread;
  /** Whom it answers, where that is not the first post. */
  answers: string | null;
  profile: CommunityProfile | null;
  onProfile: () => void;
  onChanged: (said?: string) => void;
};
type Open = "reply" | "edit" | "delete" | "report" | "history" | "block" | null;

export function PostCard({ post, thread, answers, profile, onProfile, onChanged }: PostCardProps) {
  const t = useTranslations("community");
  const all = useTranslations();
  const locale = useLocale();
  const [open, setOpen] = useState<Open>(null);
  const request = useRequest();
  const { id, body, author, createdAt, editedAt, revision, state, helpful, isHelpfulToMe, isAnswer, actions } = post;
  const path: `/${string}` = `/community/posts/${encodeURIComponent(id)}`;
  if (body === null || author === null) return <p className={`${commerce.note} ${styles.gap}`}>{t(state === "deleted" ? "wasDeleted" : "notShown")}</p>;

  const name = author.isMe ? t("you") : author.name;
  const isFirst = id === thread.first.id;
  const done = (said?: string) => {
    setOpen(null);
    onChanged(said);
  };
  const change = async (method: "PUT" | "DELETE", to: `/${string}`, sent: unknown, said?: string) => {
    const result = await request.send({ method, path: to, ...(sent !== undefined && { body: sent }) });
    if (result?.ok) done(said);
    // Someone changed it meanwhile, or it is gone. The page shows what is there now.
    else if (result && ["CONFLICT", "NOT_FOUND"].includes(result.failure.code)) onChanged();
  };
  const answer = (postId: string | null) => change("PUT", `/community/threads/${encodeURIComponent(thread.id)}/answer`, { postId }, t(postId ? "answerChosen" : "answerTakenBack"));
  const more = [
    ...(actions.includes("accept") ? [{ id: "accept", label: t(isAnswer ? "takeAnswerBack" : "chooseAnswer"), onAction: () => void answer(isAnswer ? null : id) }] : []),
    ...(actions.includes("edit") ? [{ id: "edit", label: t("edit"), onAction: () => setOpen("edit") }] : []),
    ...(author.isMe && revision > 1 ? [{ id: "history", label: t("history"), onAction: () => setOpen("history") }] : []),
    ...(actions.includes("delete") ? [{ id: "delete", label: t("delete"), onAction: () => setOpen("delete") }] : []),
    ...(actions.includes("report") ? [{ id: "report", label: t("report"), onAction: () => setOpen("report") }] : []),
    ...(!author.isMe && author.role === "student" ? [{ id: "block", label: t("block"), onAction: () => setOpen("block") }] : []),
  ];
  return (
    <article aria-label={t("postBy", { name })} className={commerce.message}>
      <p className={commerce.row}>
        <strong>{name}</strong>
        {author.role !== "student" && <StateBadge look="good">{t(`role.${author.role}`)}</StateBadge>}
        {isAnswer && <StateBadge look="good">{t("isAnswer")}</StateBadge>}
        <span className={commerce.note}>
          <time dateTime={createdAt}>{shownMoment(locale, createdAt)}</time>
          {editedAt && ` · ${t("edited", { time: shownMoment(locale, editedAt) })}`}
          {answers && ` · ${t("answers", { name: answers })}`}
        </span>
      </p>
      {state !== "visible" && (
        <p className={commerce.row}>
          <StateBadge look="wait">{t(`state.${state}`)}</StateBadge>
          {state === "held" ? t("heldHelp") : <Link href={linkedPagePath(locale, "communityDecisions")}>{t("seeDecision")}</Link>}
        </p>
      )}
      {open === "edit" ? (
        <EditForm
          post={post}
          thread={isFirst ? thread : null}
          path={path}
          onSaved={() => done(t("editSaved"))}
          onOutdated={() => onChanged()}
          onClose={() => setOpen(null)}
        />
      ) : (
        <PostText text={body} />
      )}
      <FormProblem failure={request.failure} waitSeconds={request.waitSeconds} />
      <div className={commerce.row}>
        {actions.includes("react") ? (
          <Button variant="outline" aria-label={t(isHelpfulToMe ? "notHelpfulNamed" : "helpfulNamed", { name, count: helpful })} isBusy={request.isPending} onPress={() => void change("PUT", `${path}/helpful`, { isHelpful: !isHelpfulToMe })}>
            {t(isHelpfulToMe ? "markedHelpful" : "markHelpful", { count: helpful })}
          </Button>
        ) : (
          helpful > 0 && <span className={commerce.note}>{t("helpful", { count: helpful })}</span>
        )}
        {actions.includes("reply") && !isFirst && !thread.isLocked && (
          <Button aria-label={t("replyTo", { name })} onPress={() => setOpen(open === "reply" ? null : "reply")}>
            {t("reply")}
          </Button>
        )}
        {more.length > 0 && <Menu trigger={<Button aria-label={t("moreFor", { name })}>{t("more")}</Button>} items={more} />}
      </div>
      {open === "reply" && profile && (
        <MayWrite profile={profile} onSaved={onProfile}>
          <ReplyForm thread={thread} parentId={id} onSent={done} onClose={() => setOpen(null)} />
        </MayWrite>
      )}
      {open === "delete" && (
        <div className={commerce.box}>
          <p>{t(isFirst ? "deleteFirstHelp" : "deleteHelp")}</p>
          <div className={commerce.row}>
            <HoldButton label={all("shared.holdToDelete")} question={t("deleteQuestion")} yes={t("delete")} no={all("action.cancel")} isBusy={request.isPending} onConfirm={() => void change("DELETE", `${path}?revision=${revision}`, undefined, t("deleted"))} />
            <Button onPress={() => setOpen(null)}>{all("action.cancel")}</Button>
          </div>
        </div>
      )}
      {open === "block" && (
        <div className={commerce.box}>
          <p>{t("blockHelp", { name })}</p>
          <div className={commerce.row}>
            <Button variant="outline" isBusy={request.isPending} onPress={() => void change("PUT", `/community/blocks/${encodeURIComponent(author.id)}`, { isBlocked: true }, t("blocked", { name }))}>
              {t("blockYes", { name })}
            </Button>
            <Button onPress={() => setOpen(null)}>{all("action.cancel")}</Button>
          </div>
        </div>
      )}
      {open === "report" && <Report post={post} onDone={() => done(t("reported"))} onClose={() => setOpen(null)} />}
      {open === "history" && (
        <div className={commerce.box}>
          <p className={commerce.note}>{t("historyHelp")}</p>
          <OwnList path={`${path}/history`} reply={postHistoryResponseSchema} label={t("history")} empty={t("noHistory")}>
            {({ revision: number, at, body: earlier }) => (
              <li key={number} className={commerce.item}>
                <span className={commerce.note}>{shownMoment(locale, at)}</span>
                <PostText text={earlier} />
              </li>
            )}
          </OwnList>
          <div>
            <Button variant="outline" onPress={() => setOpen(null)}>
              {all("action.close")}
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}

/** Where to find help stands here at once, whatever the reason is. Nobody has to wait for a moderator. */
function Report({ post: { id }, onDone, onClose }: { post: Post; onDone: () => void; onClose: () => void }) {
  const t = useTranslations("community");
  const locale = useLocale();
  return (
    <Action
      id={`report ${id}`}
      label={t("report")}
      isOpenAtOnce
      onClose={onClose}
      intro={
        <>
          <p>{t("reportHelp")}</p>
          <p>
            {t("danger")}{" "}
            <Link href={linkedPagePath(locale, "policy", { policy: "community" })} target="_blank">
              {t("dangerHelp")}
            </Link>
          </p>
        </>
      }
      fields={[
        { name: "reason", label: t("reason"), kind: "choice", options: reportReasons.map((reason) => ({ id: reason, label: t(`reasons.${reason}`) })) },
        { name: "note", label: t("reportNote"), kind: "long", isOptional: true, max: 1000 },
      ]}
      schema={reportPostRequestSchema}
      call={({ reason, note }) => ({ path: `/community/posts/${encodeURIComponent(id)}/reports`, body: { reason, note: note || null } })}
      explain={({ code }) => (code === "CONFLICT" ? t("alreadyReported") : undefined)}
      onDone={onDone}
    />
  );
}

type EditFormProps = {
  post: Post;
  /** The thread, when this is what it began with. Its title and tags are changed here too. */
  thread: Thread | null;
  path: `/${string}`;
  onSaved: () => void;
  onOutdated: () => void;
  onClose: () => void;
};

function EditForm({ post, thread, path, onSaved, onOutdated, onClose }: EditFormProps) {
  const t = useTranslations("community");
  const all = useTranslations();
  const work = useDraft(`community post ${post.id}`, post.revision, { body: post.body ?? "", title: thread?.title ?? "", tags: thread?.tags.join(", ") ?? "" });
  const { form, change } = work;
  const request = useRequest();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const body = { revision: post.revision, body: cleanWords(form.body), title: thread ? cleanWords(form.title) : null, tags: thread ? tagsOf(form.tags) : null };
    const checked = editPostRequestSchema.safeParse(body);
    setErrors(checked.success ? {} : oneTagError(errorsOfInput(all, checked.error, body)));
    if (!checked.success) return;
    const result = await request.send({ method: "PUT", path, body });
    if (result?.ok) {
      work.drop();
      onSaved();
    } else if (result?.failure.code === "VALIDATION_FAILED") setErrors(oneTagError(errorsOfReply(all, result.failure.fields)));
    else if (result?.failure.code === "CONFLICT") onOutdated();
  };
  return (
    <KeptForm work={work} request={{ ...request, isGone: false, save: async () => save() }} errors={errors} label={t("saveEdit")} onSave={() => void save()} onClose={onClose} other={<PostText text={post.body ?? ""} />}>
      {thread && <TextField name="title" label={t("threadTitle")} maxLength={150} value={form.title} onChange={(title) => change({ title })} />}
      <TextField autoFocus name="body" label={t("text")} help={t("editHelp")} rows={6} maxLength={5000} value={form.body} onChange={(body) => change({ body })} />
      {thread && <TextField name="tags" label={t("tags")} optional={all("form.optional")} help={t("tagsHelp")} maxLength={200} value={form.tags} onChange={(tags) => change({ tags })} />}
    </KeptForm>
  );
}
