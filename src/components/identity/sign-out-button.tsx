"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { Button } from "../controls/button";
import { callApi } from "./api-client";
import { clearDrafts } from "./drafts";
import { setViewer, viewerResource } from "./resource";

/** Ends the session. The page then moves to sign-in by itself. */
export function SignOutButton({ children, variant = "plain" }: { children: ReactNode; variant?: "outline" | "plain" }) {
  const t = useTranslations("identity");
  const [hasFailed, setHasFailed] = useState(false);

  const signOut = async () => {
    setHasFailed(false);
    const result = await callApi({ method: "POST", path: "/auth/sign-out" });
    if (result.ok) {
      clearDrafts();
      return setViewer(null);
    }
    // It may have worked although the reply was lost. The page then moves on, and nothing is shown.
    await viewerResource.load();
    setHasFailed(true);
  };

  return (
    <div>
      <Button variant={variant} onPress={() => void signOut()}>
        {children}
      </Button>
      <p role="alert">{hasFailed && t("signOutFailed")}</p>
    </div>
  );
}
