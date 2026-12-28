"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { boardsResponseSchema, communityProfileSchema, threadsQuerySchema, threadsResponseSchema, type Board, type CommunityProfile, type ThreadSummary } from "../../contracts/community";
import { linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { useTypedSearch } from "../catalogue/use-typed-search";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { MayWrite } from "./profile-form";
import { ThreadForm } from "./thread-form";

const sorts = threadsQuerySchema.shape.sort.unwrap().options;
const onlys = threadsQuerySchema.shape.only.unwrap().options;
const everything = "-";

/** P23. For signed-in people only. Others see a chosen name, never the person's own. */
export function CommunityPage() {
  return useWorkspaceViewer() ? <Community /> : null;
}

function Community() {
  const t = useTranslations("community");
  const boards = useOwn("/community/boards", boardsResponseSchema);
  const profile = useOwn("/community/profile", communityProfileSchema);
  const failure = boards.failure ?? profile.failure;
  const isReady = boards.data !== null && profile.data !== null;
  return (
    <PageFrame
      title={t("title")}
      intro={t("intro")}
      isLoading={!isReady && !failure}
      failure={isReady ? null : failure}
      onRetry={() => {
        void boards.reload();
        void profile.reload();
      }}
    >
      {boards.data && profile.data && <Feed boards={boards.data.items} profile={profile.data} onBoards={() => void boards.reload()} onProfile={() => void profile.reload()} />}
    </PageFrame>
  );
}

type FeedProps = { boards: readonly Board[]; profile: CommunityProfile; onBoards: () => void; onProfile: () => void };

function Feed({ boards, profile, onBoards, onProfile }: FeedProps) {
  const t = useTranslations("community");
  const locale = useLocale();
  const params = useSearchParams();
  const [isWriting, setIsWriting] = useState(false);
  const [search, setSearch] = useState("");
  const typed = useTypedSearch("", (text) => setSearch(text.length < 2 ? "" : text));
  // What is chosen stands in the address, so Back and a change of language keep it. The search does not: it can hold a name.
  const change = (part: Record<string, string>) => {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(part)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    history.replaceState(null, "", next.size > 0 ? `${location.pathname}?${next}` : location.pathname);
  };
  const board = boards.find(({ id }) => id === params.get("board")) ?? boards.find(({ kind }) => kind === "global") ?? boards[0];
  if (!board) return <p>{t("noBoards")}</p>;
  const sort = sorts.find((one) => one === params.get("sort")) ?? "newest";
  const only = onlys.find((one) => one === params.get("only"));
  const tag = params.get("tag")?.slice(0, 30) || undefined;
  const path = withQuery("/community/threads", { boardId: board.id, sort, only, tag, ...(search && { q: search }) });
  const mustJoin = board.kind === "group" && !board.isMember;
  return (
    <>
      <p>
        <Link href={linkedPagePath(locale, "communityDecisions")}>{t("yours")}</Link>
      </p>
      <div role="search" aria-label={t("filters")} className={commerce.filters}>
        <Select label={t("board")} placeholder={t("board")} options={boards.map(({ id, title, kind }) => ({ id, label: `${title[locale]} · ${t(`kind.${kind}`)}` }))} value={board.id} onChange={(id) => change({ board: String(id), tag: "" })} />
        <Select label={t("sort")} placeholder={t("sort")} options={sorts.map((id) => ({ id, label: t(`sorts.${id}`) }))} value={sort} onChange={(id) => change({ sort: String(id) })} />
        <Select label={t("only")} placeholder={t("only")} options={[{ id: everything, label: t("everything") }, ...onlys.map((id) => ({ id, label: t(`onlys.${id}`) }))]} value={only ?? everything} onChange={(id) => change({ only: id === everything ? "" : String(id) })} />
        <TextField type="search" label={t("search")} autoComplete="off" maxLength={100} {...typed.fieldProps} />
      </div>
      {tag && (
        <p className={commerce.row}>
          {t("withTag", { tag })}
          <Button variant="outline" onPress={() => change({ tag: "" })}>
            {t("clearTag")}
          </Button>
        </p>
      )}
      {board.description && <p className={commerce.note}>{board.description[locale]}</p>}
      {board.kind === "group" && <Membership board={board} onChanged={onBoards} />}
      {!mustJoin &&
        (isWriting ? (
          <MayWrite profile={profile} onSaved={onProfile}>
            <ThreadForm boards={boards} board={board} onClose={() => setIsWriting(false)} />
          </MayWrite>
        ) : board.canPost || profile.guidelinesVersion === 0 || !profile.pseudonym ? (
          <div>
            <Button variant="primary" onPress={() => setIsWriting(true)}>
              {t("newThread")}
            </Button>
          </div>
        ) : (
          <p className={commerce.note}>{t("readOnly")}</p>
        ))}
      {!mustJoin && (
        <OwnList key={path} path={path} reply={threadsResponseSchema} label={t("threads")} empty={t(search || only || tag ? "noMatch" : "none")}>
          {(thread) => <ThreadCard key={thread.id} thread={thread} onTag={(name) => change({ tag: name })} />}
        </OwnList>
      )}
    </>
  );
}

function Membership({ board, onChanged }: { board: Board; onChanged: () => void }) {
  const t = useTranslations("community");
  const { send, isPending, failure, waitSeconds } = useRequest();
  const toggle = async () => {
    const result = await send({ method: "PUT", path: `/community/boards/${encodeURIComponent(board.id)}/membership`, body: { isMember: !board.isMember } });
    if (result) onChanged();
  };
  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div className={commerce.row}>
        <Button variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void toggle()}>
          {t(board.isMember ? "leave" : "joinGroup")}
        </Button>
        <span className={commerce.note}>{t(board.isMember ? "isMember" : "notMember")}</span>
      </div>
    </>
  );
}

function ThreadCard({ thread, onTag }: { thread: ThreadSummary; onTag: (tag: string) => void }) {
  const t = useTranslations("community");
  const locale = useLocale();
  const { id, title, excerpt, tags, author, lastPostAt, replies, helpful } = thread;
  return (
    <li className={commerce.item}>
      <Link href={linkedPagePath(locale, "thread", { threadId: id })} className={commerce.name}>
        {title}
      </Link>
      <ThreadBadges thread={thread} />
      {excerpt && <p>{excerpt}</p>}
      <p className={commerce.note}>
        {author.isMe ? t("you") : author.name} · {t("replies", { count: replies })} · {t("helpful", { count: helpful })} · {t("lastPost", { time: shownMoment(locale, lastPostAt) })}
      </p>
      {tags.length > 0 && (
        <div className={commerce.row}>
          {tags.map((tag) => (
            <Button key={tag} aria-label={t("showTag", { tag })} onPress={() => onTag(tag)}>
              #{tag}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

export function ThreadBadges({ thread: { isPinned, isLocked, isAnswered, state, mine } }: { thread: Pick<ThreadSummary, "isPinned" | "isLocked" | "isAnswered" | "state" | "mine"> }) {
  const t = useTranslations("community");
  if (!isPinned && !isLocked && !isAnswered && state === "visible" && !mine.isSaved && !mine.isFollowed) return null;
  return (
    <p className={commerce.row}>
      {state !== "visible" && <StateBadge look="wait">{t(`state.${state}`)}</StateBadge>}
      {isPinned && <StateBadge>{t("pinned")}</StateBadge>}
      {isLocked && <StateBadge>{t("locked")}</StateBadge>}
      {isAnswered && <StateBadge look="good">{t("answered")}</StateBadge>}
      {mine.isSaved && <StateBadge>{t("saved")}</StateBadge>}
      {mine.isFollowed && <StateBadge>{t("followed")}</StateBadge>}
    </p>
  );
}
