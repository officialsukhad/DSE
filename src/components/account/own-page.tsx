"use client";

import type { ReactNode } from "react";
import type { Viewer } from "../../contracts/viewer";
import { IdentityFrame } from "../identity/identity-frame";
import { viewerResource } from "../identity/resource";
import { useSignedIn } from "../identity/use-place";

/** A page outside the workspaces for whoever is signed in. Anyone else goes to the sign-in page first. */
export function OwnPage({ title, children }: { title: string; children: (viewer: Viewer) => ReactNode }) {
  const { viewer, failure, isLoading } = useSignedIn();
  if (viewer && !isLoading) return children(viewer);
  return (
    <IdentityFrame title={title} isLoading={isLoading} failure={failure} onRetry={() => void viewerResource.load()}>
      {null}
    </IdentityFrame>
  );
}
