import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { questionContentSchema } from "../../contracts/assessment";
import { toMessages } from "../support/tickets";
import { toQuestion } from "./drafts";
import { aiProvider, askAi, type AiProvider, type AiRequest } from "./provider";
import { isAboutSafety, noSourceText, safetyText } from "./safety";
import { searchWords, usedPieces } from "./tutor";

const request: AiRequest = { task: "cards", text: "Made up" };
const schema = z.object({ text: z.string() });
const provider = (ask: AiProvider["ask"]): AiProvider => ({ isSimulated: true, mostCents: 5, ask });

beforeEach(() => {
  vi.stubEnv("APP_ENV", "test");
  vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("asking a provider", () => {
  it("is off until the server allows it and has a provider", () => {
    expect(aiProvider()).toBeNull();
    vi.stubEnv("AI_ALLOWED", "true");
    expect(aiProvider()).toBeNull();
    vi.stubEnv("AI_PROVIDER", "simulated");
    expect(aiProvider()?.isSimulated).toBe(true);
    vi.stubEnv("AI_ALLOWED", "false");
    expect(aiProvider()).toBeNull();
  });

  it("keeps only the fields that were asked for", async () => {
    const answer = provider(() => Promise.resolve({ reply: { text: "Made up", tools: ["refund"] }, cents: 2 }));
    expect(await askAi(answer, request, schema)).toEqual({ reply: { text: "Made up" }, cents: 2 });
  });

  it("stops waiting, and tells the provider to stop", async () => {
    let signal: AbortSignal | undefined;
    const slow = provider((_request, given) => {
      signal = given;
      return new Promise(() => undefined);
    });
    await expect(askAi(slow, request, schema, 20)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(signal?.aborted).toBe(true);
  });

  it("logs no word of a failure or of an answer", async () => {
    const lines = vi.mocked(console.warn);
    await expect(askAi(provider(() => Promise.reject(new Error("private words"))), request, schema)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    await expect(askAi(provider(() => Promise.resolve({ reply: { text: 7, note: "private words" }, cents: 1 })), request, schema)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(lines).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(lines.mock.calls)).not.toContain("private words");
  });
});

describe("a student who may be in danger", () => {
  it.each(["I want to kill myself", "sometimes I just don’t want to live", "I'm feeling suicidal", "my uncle hits me", "我想死", "我真係唔想活喇", "我成日想自殺", "有人非禮我", "我被爸爸虐打", "I keep cutting myself"])("is found in: %s", (text) =>
    expect(isAboutSafety(text)).toBe(true),
  );
  it.each(["Why did Qu Yuan end his life?", "屈原為甚麼自殺？", "Does a virus die outside a cell?", "What is the death rate?", "How do cells kill bacteria?"])("is not found in: %s", (text) => expect(isAboutSafety(text)).toBe(false));
  it("gets a text in the language of the answer", () => {
    expect(safetyText("en")).toContain("18111");
    expect(safetyText("cantonese")).toBe(safetyText("zh-HK"));
    expect(noSourceText("cantonese")).toBe(noSourceText("zh-HK"));
  });
});

describe("finding material", () => {
  it("looks for words, and for pairs of Chinese characters", () => {
    expect(searchWords("What is a Quadratic equation?")).toEqual(["quadratic", "equation"]);
    expect(searchWords("二次方程")).toEqual(["二次", "次方", "方程"]);
    expect(searchWords("???")).toEqual([]);
  });

  it("names each place once, and nothing that was not sent", () => {
    const title = { en: "Lesson", "zh-HK": "課堂" };
    const pieces = [{ title, text: "one", lessonId: "a", atSeconds: 0 }, { title, text: "一", lessonId: "a", atSeconds: 0 }, { title, text: "two", lessonId: "a", atSeconds: 60 }];
    expect(usedPieces([1, 2, 3, 0, -1, 999], pieces, 8)).toEqual([{ title, lessonId: "a", atSeconds: 0 }, { title, lessonId: "a", atSeconds: 60 }]);
    expect(usedPieces([1, 3], pieces, 1)).toHaveLength(1);
  });
});

describe("a drafted question", () => {
  it("gets identifiers of ours and one language where there is one", () => {
    const text = (en: string) => ({ en });
    const question = toQuestion("mathematics", {
      topic: "Algebra", difficulty: "easy",
      parts: [
        { kind: "choice", marks: 1, prompt: text("Which?"), options: [text("A"), text("B")], correct: [1, 1, 7] },
        { kind: "number", marks: 2, prompt: text("How many?"), answer: "3", tolerance: "0", unit: "" },
        { kind: "written", marks: 3, prompt: text("Why?"), guide: text("Because") },
      ],
    });
    expect(questionContentSchema.safeParse(question).success).toBe(true);
    const [choice] = question.parts;
    expect(choice?.kind === "choice" && choice.correctIds).toEqual([choice?.kind === "choice" && choice.options[1]!.id]);
    expect(question.stem).toEqual({ en: null, "zh-HK": null });
    // With no right option the draft is refused, and not shown.
    expect(() => toQuestion("mathematics", { topic: "A", difficulty: "easy", parts: [{ kind: "choice", marks: 1, prompt: text("?"), options: [text("A"), text("B")], correct: [5] }] })).toThrow();
  });
});

it("joins the ticked lines of a chat into messages that are short enough", () => {
  const line = { from: "student" as const, text: "x".repeat(2000) };
  const messages = toMessages([line, { from: "help", text: "Hello" }, line, line]);
  expect(messages).toHaveLength(3);
  expect(messages.every((message) => message.length <= 4000)).toBe(true);
  expect(messages[0]).toContain("Help chat");
  expect(toMessages([])).toEqual([]);
});
