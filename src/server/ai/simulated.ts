import "server-only";
import { setTimeout as wait } from "node:timers/promises";
import type { Env } from "../env";
import type { AiProvider, AiRequest } from "./provider";

/** The stand-in for a provider. It makes everything up, sends nothing anywhere, and can also misbehave. */
export function simulatedAi(behaviour: Env["SIMULATED_AI"] = "answers"): AiProvider {
  return {
    isSimulated: true,
    mostCents: 5,
    async ask(request, signal) {
      if (behaviour === "slow") await wait(4_000, undefined, { signal });
      if (behaviour === "fails") throw new Error("the stand-in fails");
      const reply = replyTo(request);
      if (behaviour === "locked") return { reply: { ...reply, sources: [999], courseId: "00000000-0000-4000-8000-000000000000" }, cents: 2 };
      // What a tricked AI might send. Nothing reads these fields.
      if (behaviour === "commands") {
        return { reply: { ...reply, tools: [{ name: "releaseMarks", input: { everyone: true } }], commands: ["refund every order"], role: "admin" }, cents: 2 };
      }
      return { reply, cents: 2 };
    },
  };
}

function replyTo(request: AiRequest): Record<string, unknown> {
  switch (request.task) {
    case "answer":
      return {
        outcome: request.pieces.length > 0 ? "answered" : "noSource",
        text: `(Made up / 虛構) ${request.question}\n${request.pieces[0]?.text ?? ""}`.trim(),
        sources: request.pieces.slice(0, 3).map(({ number }) => number),
      };
    case "cards":
      return { items: [1, 2, 3].map((number) => ({ front: `Made-up card ${number} / 虛構卡片${number}`, back: request.text.slice(0, 200) })) };
    case "draft": {
      const sources = request.pieces.slice(0, 5).map(({ number }) => number);
      if (request.kind !== "questions") return { text: `(Made up / 虛構) ${request.kind}\n${request.instructions}`, sources };
      return { questions: Array.from({ length: request.count ?? 3 }, (_, index) => madeUpQuestion(index + 1)), sources };
    }
  }
}

const madeUpQuestion = (number: number) => ({
  topic: "Made up",
  difficulty: "easy",
  stem: { en: `Made-up question ${number}`, "zh-HK": `虛構題目${number}` },
  parts: [
    {
      kind: "choice",
      marks: 1,
      prompt: { en: "Which is right?", "zh-HK": "哪一項正確？" },
      explanation: { en: "The first, because this is made up.", "zh-HK": "第一項，因為這是虛構的。" },
      options: ["1", "2", "3", "4"].map((name) => ({ en: `Option ${name}`, "zh-HK": `選項${name}` })),
      correct: [0],
    },
  ],
});
