"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { PageFrame } from "../commerce/parts";
import { StateMessage } from "../states/state-message";
import { useWorkspaceViewer } from "../shell/workspace-frame";

type StudentFrameProps = ComponentProps<typeof PageFrame> & {
  /** Instead of "not found", which would not tell a student that their access has ended. */
  gone: { title: string; message: string; href: string; label: string };
};

/** A page about something that opens only while the student has the course. */
export function StudentFrame({ gone, failure = null, children, ...props }: StudentFrameProps) {
  if (!useWorkspaceViewer()) return null;
  if (failure?.code !== "NOT_FOUND") {
    return (
      <PageFrame failure={failure} {...props}>
        {children}
      </PageFrame>
    );
  }
  return (
    <PageFrame title={gone.title}>
      <StateMessage kind="unavailable" title={gone.message} actions={<Link href={gone.href}>{gone.label}</Link>} />
    </PageFrame>
  );
}
