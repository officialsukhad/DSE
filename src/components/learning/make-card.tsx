"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { destinationPath } from "../../contracts/routes";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { CardForm, type CardStart } from "./card-form";

/** A button beside a note or a mistake that makes a flashcard from it. */
export function MakeCard({ from, start }: { from: string; start: CardStart }) {
  const t = useTranslations("cards");
  const locale = useLocale();
  const [step, setStep] = useState<"closed" | "open" | "saved">("closed");
  if (step === "open") {
    // Saving closes the form as well, and "saved" is what stays.
    return <CardForm item={`card from ${from}`} card={null} start={start} onSaved={() => setStep("saved")} onClose={() => setStep((now) => (now === "saved" ? now : "closed"))} />;
  }
  return (
    <div className={commerce.row}>
      <Button variant="outline" onPress={() => setStep("open")}>
        {t("make")}
      </Button>
      <span role="status">{step === "saved" && <Link href={destinationPath(locale, "student", "flashcards")}>{t("made")}</Link>}</span>
    </div>
  );
}
