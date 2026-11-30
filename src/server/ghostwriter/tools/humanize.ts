// `humanize_essay` tool — sends ctx.essay through the humanizer (StealthGPT),
// stores the result in ctx.humanizedContent, and emits a context_update so
// the client can render the humanized text live.
//
// UndetectableAI was retired; a stored or model-supplied "UndetectableAI"
// provider value is accepted and runs StealthGPT.

import { getHumanizerApiKey } from "@/server/backendConfig";
import type { Tool } from "@/server/ghostwriter/agent/tools";
import { emit } from "@/server/ghostwriter/agent/runs";
import { deductCredits, creditsFromWords, countWords } from "@/server/ghostwriter/shared/credits";

const STEALTHGPT_URL = "https://www.stealthgpt.ai/api/stealthify";

type HumanizeArgs = {
  provider?: "StealthGPT" | "UndetectableAI";
};

type HumanizeResult = {
  provider: string;
  outputLength: number;
  nextRecommendedAction: string;
};

export const humanizeEssayTool: Tool<HumanizeArgs, HumanizeResult> = {
  name: "humanize_essay",
  description:
    "Send the drafted essay through the humanizer. Reads ctx.essay. Writes humanized text to ctx.humanizedContent. Ask the user with field=\"humanizerChoice\" before calling this. Takes no meaningful arguments.",
  parameters: {
    type: "object",
    additionalProperties: false,
    properties: {
      provider: {
        type: "string",
        enum: ["StealthGPT"],
        description: "Optional. Only StealthGPT is supported.",
      },
    },
  },
  timeoutMs: 180_000,
  stepTitle: () => "Humanizing the essay",
  async execute(args, { run }) {
    const ctx = run.context;
    if (!ctx.essay?.trim()) {
      throw new Error("humanize_essay: essay is missing — run write_essay first.");
    }

    void args; // provider is ignored: StealthGPT is the only humanizer
    const provider = "StealthGPT" as const;
    const humanized = await runStealthGPT(ctx.essay);

    ctx.humanizedContent = humanized;
    ctx.humanizerProvider = provider;

    emit(run, {
      type: "context_update",
      patch: {
        humanizedContent: humanized,
        humanizeProvider: provider,
        humanizerProvider: provider,
      },
    });

    // Deduct humanizer credits based on the source essay word count —
    // matches HumanizerView's pattern of using the target/input word count.
    const essayWords = countWords(ctx.essay ?? "");
    if (essayWords > 0 && run.authToken) {
      await deductCredits(
        run.authToken,
        "humanizer",
        creditsFromWords(essayWords),
        `${run.id}:humanizer`,
      ).catch((err: unknown) => {
        emit(run, {
          type: "step_error",
          id: `${run.id}-credits-humanizer`,
          error: err instanceof Error ? err.message : "Humanizer credit deduction failed.",
          retryable: false,
        });
      });
    }

    return {
      provider,
      outputLength: humanized.length,
      nextRecommendedAction: "ask_user(paragraphSplitChoice)",
    };
  },
};

// ─── StealthGPT ──────────────────────────────────────────────────────────────

async function runStealthGPT(essay: string): Promise<string> {
  const apiKey = await getHumanizerApiKey("stealthgpt");

  const response = await fetch(STEALTHGPT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-token": apiKey,
    },
    body: JSON.stringify({
      prompt: essay,
      rephrase: false,
      tone: "Standard",
      mode: "Medium",
      detector: "GPTZero",
    }),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`StealthGPT ${response.status}: ${text}`);
  }

  const data = (await response.json()) as { result?: string };
  const result = data.result?.trim();
  if (!result) throw new Error("StealthGPT returned an empty result.");
  return result;
}
