import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedRequest } from "@/server/routeAuth";
import { getOpenRouterConfig } from "@/server/backendConfig";
import { getHumanizerApiKey } from "@/server/backendConfig";

async function humanizeSuggestion(text: string, apiKey: string): Promise<string> {
  try {
    const res = await fetch("https://www.stealthgpt.ai/api/stealthify", {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-token": apiKey },
      body: JSON.stringify({ prompt: text, rephrase: true, tone: "HighSchool", mode: "Low", detector: "GPTZero" }),
    });
    if (!res.ok) return text;
    const data = await res.json() as { result?: string };
    return data.result?.trim() || text;
  } catch {
    return text;
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedRequest(request);
  if ("response" in auth) return auth.response;

  const { sourceContent, sourceTitle, sourceUrl, essayContext, humanize, inTextCitation, citationStyle } =
    await request.json() as {
      sourceContent: string;
      sourceTitle: string;
      sourceUrl: string;
      essayContext: string;
      humanize: boolean;
      inTextCitation?: string;
      citationStyle?: string;
    };

  if (!sourceContent) return NextResponse.json({ error: "Missing sourceContent" }, { status: 400 });

  try {
    const { apiKey, model } = await getOpenRouterConfig("primary");

    const citationInstruction = inTextCitation
      ? `End the sentence with this ${citationStyle?.toUpperCase() ?? "in-text"} citation exactly as written: ${inTextCitation}`
      : "Do not add a citation.";

    const prompt = `You are a writing assistant. A student is writing an essay and is referencing the following source.

SOURCE TITLE: ${sourceTitle}
SOURCE URL: ${sourceUrl}
SOURCE EXCERPT:
${sourceContent.slice(0, 3000)}

${essayContext ? `STUDENT'S ESSAY SO FAR (last ~500 chars):
${essayContext.slice(-500)}

` : ""}Write ONE natural continuation sentence the student could write next in their essay that naturally incorporates information from this source. The sentence should flow naturally after whatever they have written. ${citationInstruction} Write ONLY the sentence itself, no explanation, no quotes around it.`;

    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], max_tokens: 120 }),
    });

    if (!res.ok) return NextResponse.json({ error: "Model error" }, { status: 500 });
    const data = await res.json() as { choices?: { message?: { content?: string } }[] };
    let suggestion = data.choices?.[0]?.message?.content?.trim() ?? "";

    if (humanize && suggestion) {
      const humKey = await getHumanizerApiKey("stealthgpt");
      suggestion = await humanizeSuggestion(suggestion, humKey);
    }

    return NextResponse.json({ suggestion });
  } catch (err) {
    console.error("[suggest]", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
