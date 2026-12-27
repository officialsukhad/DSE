"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { z } from "zod";
import { attemptSchema, extraTimes, testsResponseSchema, type startAttemptRequestSchema } from "../../contracts/assessment";
import { linkedPagePath } from "../../contracts/routes";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { callApi } from "../identity/api-client";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";

type Start = z.infer<typeof startAttemptRequestSchema>;

/** Starts an attempt and opens it. If the test is open already, that one opens. */
export function useStart() {
  const locale = useLocale();
  const router = useRouter();
  const request = useRequest();
  const open = (attemptId: string) => router.push(linkedPagePath(locale, "exam", { attemptId }));
  const start = async (asked: Start) => {
    const result = await request.send({ method: "POST", path: withQuery("/attempts", { locale }), body: asked, reply: attemptSchema, isKeyed: true });
    if (result?.ok) return open(result.data.id);
    if (result?.failure.code !== "CONFLICT" || asked.from !== "test") return;
    let cursor: string | undefined;
    do {
      const page = await callApi({ method: "GET", path: withQuery("/tests", { locale, cursor }), reply: testsResponseSchema });
      if (!page.ok) return;
      const attemptId = page.data.items.find(({ id }) => id === asked.testId)?.openAttemptId;
      if (attemptId) return open(attemptId);
      cursor = page.data.nextCursor ?? undefined;
    } while (cursor);
  };
  return { ...request, start };
}

type StartTestProps = { testId: string; title: string; minutes: number | null; label?: string };

/** The button that starts a test. A test with a time limit first says what that means. */
export function StartTest({ testId, title, minutes, label }: StartTestProps) {
  const t = useTranslations("startTest");
  const all = useTranslations();
  const { start, isPending, failure, waitSeconds } = useStart();
  const [isAsking, setIsAsking] = useState(false);
  const [extra, setExtra] = useState<(typeof extraTimes)[number]>(0);
  const words = label ?? t("start");
  const problem = failure?.code === "ACTION_FORBIDDEN" ? <p role="alert">{t("noneLeft")}</p> : <FormProblem failure={failure} waitSeconds={waitSeconds} />;
  if (!isAsking) {
    return (
      <div className={commerce.stack}>
        {problem}
        <div>
          <Button
            variant="outline"
            aria-label={`${words}: ${title}`}
            isBusy={isPending}
            isDisabled={waitSeconds > 0}
            onPress={() => (minutes === null ? void start({ from: "test", testId, extraPercent: 0 }) : setIsAsking(true))}
          >
            {words}
          </Button>
        </div>
      </div>
    );
  }
  // As the server counts it, to the second.
  const seconds = ((minutes ?? 0) * 60 * (100 + extra)) / 100;
  const total = t("time", { minutes: Math.floor(seconds / 60), seconds: Math.floor(seconds % 60) });
  return (
    <div role="group" aria-label={title} className={commerce.box}>
      <p>{t("rules", { time: total })}</p>
      <Select
        label={t("extra")}
        help={t("extraHelp")}
        placeholder={t("extra")}
        options={extraTimes.map((percent) => ({ id: String(percent), label: percent === 0 ? t("noExtra") : t("percent", { percent }) }))}
        value={String(extra)}
        onChange={(key) => setExtra(Number(key) as typeof extra)}
      />
      {problem}
      <div className={commerce.row}>
        <Button variant="primary" autoFocus isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void start({ from: "test", testId, extraPercent: extra })}>
          {t("startNow")}
        </Button>
        <Button variant="outline" onPress={() => setIsAsking(false)}>
          {all("action.cancel")}
        </Button>
      </div>
    </div>
  );
}
