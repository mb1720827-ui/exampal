import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AIBusyError, makeQuestions } from "./ai";

const draft = (stem: string, right: string) => ({ stem, options: [right, "Lagos", "Kano", "Jos"], answer: 0, explanation: `It is ${right}.` });
const drafts = [draft("What is the capital of Nigeria?", "Abuja"), draft("What is the capital of Ghana?", "Accra"), draft("Capital of Togo is which city?", "Lomé")];

/** Answers like Gemini: drafts first, then blind verdicts worked out from the prompt it was sent. */
function gemini(verdict: (letter: string, number: number) => { answer: string; problems: string[] }) {
  const calls: { input: { type: string; text?: string; data?: string }[]; store: boolean }[] = [];
  const reply = (body: unknown) =>
    Response.json({ status: "completed", steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text: JSON.stringify(body) }] }] });
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push(body);
    if (calls.length === 1) return reply({ questions: drafts });
    const blocks = String(body.input[0].text).split("\n\n---\n\n");
    return reply({
      verdicts: blocks.map((block, i) => ({ number: i + 1, note: "", ...verdict(/([A-D])\. (?:Abuja|Accra|Lomé)/.exec(block)![1], i + 1) })),
    });
  });
  return calls;
}

beforeEach(() => vi.stubEnv("GEMINI_API_KEY", "test"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("makeQuestions", () => {
  it("keeps only questions the blind second answer agrees with", async () => {
    gemini((letter, n) => ({ answer: n === 2 ? "none" : letter, problems: n === 3 ? ["ambiguous"] : [] }));
    const kept = await makeQuestions({ exam: "Geography", topic: "Capitals" });
    expect(kept.map((q) => q.options[q.answer])).toEqual(["Abuja"]);
  });

  it("sends the notes and photo to both calls, never the answer key, and asks Google not to store them", async () => {
    const calls = gemini((letter) => ({ answer: letter, problems: [] }));
    await makeQuestions({ exam: "Geography", topic: "Capitals", notes: "my notes", photo: { data: "abc", mimeType: "image/jpeg" } });
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.store).toBe(false);
      expect(call.input[0].text).toContain("my notes");
      expect(call.input[1]).toMatchObject({ type: "image", data: "abc" });
    }
    expect(calls[1].input[0].text).not.toContain("It is Abuja");
  });

  it("uses the next model when the first is overloaded", async () => {
    gemini((letter) => ({ answer: letter, problems: [] }));
    const working = fetch;
    const models: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      models.push(JSON.parse(String(init.body)).model);
      return models.length === 1 ? new Response("", { status: 503 }) : working(url, init);
    });
    expect(await makeQuestions({ exam: "Geography", topic: "Capitals" })).toHaveLength(3);
    expect(models[1]).not.toBe(models[0]);
  });

  it("reports a slow AI as busy", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => init.signal!.throwIfAborted());
    await expect(makeQuestions({ exam: "Geography", topic: "Capitals" })).rejects.toBeInstanceOf(AIBusyError);
    vi.restoreAllMocks();
  });

  it("reports a used-up free limit as busy", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 429 }));
    await expect(makeQuestions({ exam: "Geography", topic: "Capitals" })).rejects.toBeInstanceOf(AIBusyError);
  });
});
