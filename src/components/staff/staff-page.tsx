"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { staffResponseSchema, type StaffInvitation, type StaffMember, type StaffWorkspace } from "../../contracts/staff";
import { shownDate } from "../account/dates";
import { Editor } from "../account/editor";
import { Section } from "../account/section";
import { useOwnPages } from "../account/use-own-pages";
import { Button } from "../controls/button";
import { accessDraft, invitationDraft } from "../identity/drafts";
import { FormProblem } from "../identity/form-problem";
import styles from "../identity/identity.module.css";
import { IdentityFrame } from "../identity/identity-frame";
import { useRequest } from "../identity/use-request";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { AccessForm } from "./access-form";
import { InvitationForm } from "./invitation-form";

/** P28a. Who is staff, and who is invited. Only someone who may grant roles sees it, and the server checks each request. */
export function StaffPage() {
  const t = useTranslations();
  const viewer = useWorkspaceViewer();
  if (!viewer) return null;
  if (!viewer.permissions.includes("role.grant")) {
    return (
      <StateMessage
        kind="unavailable"
        isPage
        title={t("error.actionForbidden.title")}
        message={t("error.actionForbidden.message")}
      />
    );
  }
  return <StaffList viewerId={viewer.id} />;
}

/** What happened to one member or invitation. */
type Said = { id: string; message: string };

function StaffList({ viewerId }: { viewerId: string }) {
  const t = useTranslations("staff");
  const { items, isLoaded, failure, reload, hasMore, showMore, moreFailure } = useOwnPages("/admin/staff", staffResponseSchema);
  const [said, setSaid] = useState<Said | null>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  // A card says for itself what happened, and takes that and the focus with it when it leaves the list.
  const message = said && isLoaded && !items.some(({ id }) => id === said.id) ? said.message : "";
  useEffect(() => {
    if (message) notice.current?.focus();
  }, [message]);
  return (
    <IdentityFrame
      title={t("title")}
      intro={t("intro")}
      isLoading={!isLoaded && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      <Editor
        id="invitation"
        title={t("giveAccess")}
        editLabel={t("invite")}
        onOpen={() => {
          setSaid(null);
          invitationDraft.reset();
        }}
        onClosed={reload}
        view={<p>{t("giveAccessIntro")}</p>}
      >
        {(close) => <InvitationForm onDone={close} />}
      </Editor>
      <p ref={notice} role="status" tabIndex={-1} className={styles.start}>
        {message}
      </p>
      {items.map((item) =>
        item.kind === "member" ? (
          <Member key={item.id} member={item} isSelf={item.id === viewerId} onChanged={reload} onSaid={setSaid} />
        ) : (
          <Invitation
            key={item.id}
            invitation={item}
            onGone={async (message) => {
              await reload();
              setSaid({ id: item.id, message });
            }}
          />
        ),
      )}
      <FormProblem failure={moreFailure} waitSeconds={0} />
      {hasMore && (
        <div>
          <Button variant="outline" onPress={() => void showMore()}>
            {t("more")}
          </Button>
        </div>
      )}
    </IdentityFrame>
  );
}

function useWorkspaceNames() {
  const t = useTranslations("workspace");
  const locale = useLocale();
  return (workspaces: readonly StaffWorkspace[]) =>
    new Intl.ListFormat(locale, { type: "unit" }).format(workspaces.map((workspace) => t(workspace)));
}

type MemberProps = { member: StaffMember; isSelf: boolean; onChanged: () => Promise<void>; onSaid: (said: Said | null) => void };

function Member({ member, isSelf, onChanged, onSaid }: MemberProps) {
  const t = useTranslations("staff");
  const names = useWorkspaceNames();
  const title = member.displayName ?? member.email;
  const view = (
    <p>
      {member.email}
      <br />
      {names(member.workspaces)}
    </p>
  );
  if (isSelf) {
    return (
      <Section title={title}>
        {view}
        <p>{t("self")}</p>
      </Section>
    );
  }
  return (
    <Editor
      id={`member-${member.id}`}
      title={title}
      editLabel={t("change", { name: title })}
      onOpen={() => {
        onSaid(null);
        accessDraft.set({ workspaces: member.workspaces, reason: "" });
      }}
      onClosed={onChanged}
      view={view}
    >
      {(close) => (
        <AccessForm
          member={member}
          onDone={(message) => {
            onSaid({ id: member.id, message });
            close(message);
          }}
        />
      )}
    </Editor>
  );
}

type InvitationProps = { invitation: StaffInvitation; onGone: (message: string) => Promise<void> };

function Invitation({ invitation, onGone }: InvitationProps) {
  const t = useTranslations("staff");
  const locale = useLocale();
  const names = useWorkspaceNames();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const { id, email, workspaces, expiresAt } = invitation;

  const withdraw = async () => {
    const result = await send({ method: "DELETE", path: `/admin/staff/invitations/${encodeURIComponent(id)}` });
    if (!result) return;
    // One that is already gone is what the person wanted.
    if (result.ok || result.failure.code === "NOT_FOUND") await onGone(t("withdrawn", { email }));
    else if (result.failure.code === "CONFLICT") await onGone(t("alreadyUsed", { email }));
  };
  return (
    <Section title={email}>
      <p>
        {names(workspaces)}
        <br />
        {t("invitedUntil", { date: shownDate(locale, expiresAt) })}
      </p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div>
        <Button variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void withdraw()}>
          {t("withdraw", { email })}
        </Button>
      </div>
    </Section>
  );
}
