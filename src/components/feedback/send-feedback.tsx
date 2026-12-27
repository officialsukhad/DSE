"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { z } from "zod";
import { sendFeedbackRequestSchema, type Feedback, type feedbackAboutSchema } from "../../contracts/requests";
import { Action, type ActionField } from "../operations/action";

type SendFeedbackProps = {
  kind: Feedback["kind"];
  about: z.infer<typeof feedbackAboutSchema>;
  /** Names what it is about, where several stand on one page. */
  named?: string;
  onSent?: () => void;
};

const stars = [5, 4, 3, 2, 1] as const;

/** Private words to staff: a mistake in the content, a rating, a suggestion or a problem. Nothing of it is ever published. */
export function SendFeedback({ kind, about, named, onSent }: SendFeedbackProps) {
  const t = useTranslations("feedback");
  /** The same for every try, so that a lost reply never makes two. */
  const [id, setId] = useState(() => crypto.randomUUID());
  const [isSent, setIsSent] = useState(false);
  const isRating = kind === "tutorRating";
  const fields: ActionField[] = [
    ...(isRating ? [{ name: "stars", label: t("stars"), kind: "choice" as const, options: stars.map((count) => ({ id: String(count), label: t("starCount", { count }) })) }] : []),
    { name: "message", label: t(`message.${kind}`), kind: "long", isOptional: isRating, max: 4000 },
  ];
  return (
    <div>
      <p role="status">{isSent && t("sent")}</p>
      {!isSent && (
        <Action
          id={`feedback ${kind} ${JSON.stringify(about)}`}
          label={t(`start.${kind}`)}
          {...(named && { named })}
          intro={t(`intro.${kind}`)}
          fields={fields}
          schema={sendFeedbackRequestSchema}
          call={({ message, stars: chosen }) => ({ path: "/feedback", body: { id, kind, about, message: message || null, stars: chosen ? Number(chosen) : null } })}
          onDone={() => {
            setId(crypto.randomUUID());
            if (onSent) onSent();
            else setIsSent(true);
          }}
        />
      )}
    </div>
  );
}
