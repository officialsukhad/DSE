"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ticketFeedbackSchema } from "../../contracts/support-desk";
import type { Ticket } from "../../contracts/tickets";
import { Said, Section } from "../commerce/parts";
import { Action } from "../operations/action";

/** The student says how the help was, once there was an answer. */
export function TicketStars({ ticket: { id, state, feedback } }: { ticket: Ticket }) {
  const t = useTranslations("ticketStars");
  const [sent, setSent] = useState<Ticket["feedback"]>(null);
  const given = sent ?? feedback;
  if (state === "open") return null;
  return (
    <Section title={t("title")}>
      <Said>{sent ? t("thanks") : ""}</Said>
      {given && <p>{t("given", { choice: t(`choice.${given.stars as 1 | 2 | 3 | 4 | 5}`) })}</p>}
      <Action
        key={given ? `${given.stars} ${given.comment}` : "none"}
        id={`stars ${id}`}
        label={t(given ? "change" : "send")}
        intro={t("intro")}
        fields={[
          { name: "stars", label: t("stars"), kind: "choice", options: ([5, 4, 3, 2, 1] as const).map((count) => ({ id: String(count), label: t(`choice.${count}`) })) },
          { name: "comment", label: t("comment"), help: t("commentHelp"), kind: "long", isOptional: true, max: 1000 },
        ]}
        start={{ stars: given ? String(given.stars) : "", comment: given?.comment ?? "" }}
        schema={ticketFeedbackSchema}
        call={({ stars, comment }) => ({ method: "PUT", path: `/tickets/${encodeURIComponent(id)}/feedback`, body: { stars: stars ? Number(stars) : null, comment: comment || null } })}
        onDone={(_, values) => setSent({ stars: Number(values.stars), comment: values.comment || null })}
      />
    </Section>
  );
}
