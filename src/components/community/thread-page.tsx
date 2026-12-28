"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { communityProfileSchema, repliesResponseSchema, threadSchema, type CommunityProfile, type Post, type Thread } from "../../contracts/community";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import commerce from "../commerce/commerce.module.css";
import { Said, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { StudentFrame } from "../learning/student-frame";
import { useAll } from "../publishing/use-all";
import { ThreadBadges } from "./community-page";
import styles from "./community.module.css";
import { PostCard } from "./post-card";
import { MayWrite } from "./profile-form";
import { ReplyForm } from "./reply-form";

/** P23. One thread. What others may not read any more is not in the reply, so it is not in the page either. */
export function ThreadPage({ threadId }: { threadId: string }) {
  const t = useTranslations("community");
  const locale = useLocale();
  const path: `/${string}` = `/community/threads/${encodeURIComponent(threadId)}`;
  const { data: thread, failure, reload } = useOwn(path, threadSchema);
  const profile = useOwn("/community/profile", communityProfileSchema);
  const back = { href: destinationPath(locale, "student", "community"), label: t("title") };
  return (
    <StudentFrame title={thread?.title ?? t("title")} back={back} isLoading={!thread && !failure} failure={failure} onRetry={() => void reload()} gone={{ title: t("title"), message: t("gone"), ...back }}>
      {thread && <OneThread thread={thread} path={path} profile={profile.data} onProfile={() => void profile.reload()} reload={() => void reload()} />}
    </StudentFrame>
  );
}

type OneThreadProps = { thread: Thread; path: `/${string}`; profile: CommunityProfile | null; onProfile: () => void; reload: () => void };

function OneThread({ thread, path, profile, onProfile, reload }: OneThreadProps) {
  const t = useTranslations("community");
  const all = useTranslations();
  const locale = useLocale();
  const replies = useAll(`${path}/replies`, repliesResponseSchema);
  const [said, setSaid] = useState("");
  const { first, board, tags } = thread;
  const posts = [first, ...(replies.items ?? [])];
  const refresh = (words = "") => {
    setSaid(words);
    reload();
    replies.reload();
  };
  const card = (post: Post) => {
    const parent = post.parentId && post.parentId !== first.id ? posts.find(({ id }) => id === post.parentId) : undefined;
    return <PostCard key={post.id} post={post} thread={thread} answers={parent ? (parent.author?.name ?? t("someone")) : null} profile={profile} onProfile={onProfile} onChanged={refresh} />;
  };
  return (
    <>
      <p className={commerce.note}>
        {board.title[locale]}
        {tags.length > 0 && ` · ${tags.map((tag) => `#${tag}`).join(" ")}`}
      </p>
      <ThreadBadges thread={{ ...thread, mine: { ...thread.mine, isSaved: false, isFollowed: false } }} />
      <ThreadChoices thread={thread} path={path} reload={reload} />
      <Said>{said}</Said>
      {card(first)}
      <Section title={t("repliesTitle", { count: thread.replies })}>
        {replies.hasFailed ? (
          <div role="alert" className={commerce.row}>
            <p>{t("repliesFailed")}</p>
            <Button variant="outline" onPress={replies.reload}>
              {all("action.tryAgain")}
            </Button>
          </div>
        ) : !replies.items ? (
          <p role="status" data-loading="">{all("a11y.loadingContent")}</p>
        ) : replies.items.length === 0 ? (
          <p>{t("noReplies")}</p>
        ) : (
          <ol className={styles.replies}>
            {replies.items.map((post) => (
              <li key={post.id} data-nested={(post.parentId !== null && post.parentId !== first.id) || undefined}>
                {card(post)}
              </li>
            ))}
          </ol>
        )}
      </Section>
      {thread.isLocked ? (
        <p>{t("lockedHelp")}</p>
      ) : (
        first.actions.includes("reply") &&
        profile && (
          <Section title={t("writeReply")}>
            <MayWrite profile={profile} onSaved={onProfile}>
              <ReplyForm thread={thread} parentId={null} onSent={refresh} />
            </MayWrite>
          </Section>
        )
      )}
    </>
  );
}

/** Saving, following and muting are the reader's own. Nobody else sees them. */
function ThreadChoices({ thread: { mine }, path, reload }: { thread: Thread; path: `/${string}`; reload: () => void }) {
  const t = useTranslations("community");
  const { send, isPending, failure, waitSeconds } = useRequest();
  const change = async (part: Partial<Thread["mine"]>) => {
    if (await send({ method: "PUT", path: `${path}/mine`, body: { ...mine, ...part } })) reload();
  };
  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div role="group" aria-label={t("choices")} className={commerce.row}>
        {(["isSaved", "isFollowed", "isMuted"] as const).map((key) => (
          <Button key={key} variant="outline" isBusy={isPending} onPress={() => void change({ [key]: !mine[key] })}>
            {t(`${key}.${mine[key] ? "off" : "on"}`)}
          </Button>
        ))}
      </div>
    </>
  );
}
