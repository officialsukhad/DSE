"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { Viewer } from "../../contracts/viewer";
import { viewerResource } from "../identity/resource";
import { useSignedIn } from "../identity/use-place";
import { StateMessage } from "../states/state-message";
import { PageFrame } from "./parts";

type SignedInOnlyProps = { title: string; studentsOnly?: boolean; children: (viewer: Viewer) => ReactNode };

/** A page about buying, for someone who is signed in. Anyone else signs in first and comes back. */
export function SignedInOnly({ title, studentsOnly = false, children }: SignedInOnlyProps) {
  const t = useTranslations("buying");
  const { viewer, failure, isLoading } = useSignedIn();
  if (!viewer) return <PageFrame title={title} isLoading={isLoading} failure={failure} onRetry={() => void viewerResource.load()} />;
  if (studentsOnly && !viewer.workspaces.includes("student")) {
    return (
      <PageFrame title={title}>
        <StateMessage kind="unavailable" title={t("studentsOnly")} />
      </PageFrame>
    );
  }
  return children(viewer);
}
