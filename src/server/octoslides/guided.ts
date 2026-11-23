import { getOpenRouterConfig } from "@/server/backendConfig";
import { MAX_SLIDES, SCRIPT_TONES, SLIDE_DIRECTIONS, SLIDE_TRANSITIONS } from "@/lib/guidedSlides";

/**
 * Iris plans guided decks and writes their scripts. The prompts are the
 * Octopilot app's (octopilot-rs `guided_slides.rs`), so a deck is planned the
 * same way on the web and the phone. Free, like Lily's outlines.
 */

const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
const MAX_PROMPT = 8_000;

export type PlannedSlide = { title: string; content: string; direction: string };

export class GuidedError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const quoted = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join(", ");
const directionOf = (s: unknown) => SLIDE_DIRECTIONS.find((d) => d.toLowerCase() === clip(s, 40).toLowerCase()) ?? "Bullets";
const transitionOf = (s: unknown) => SLIDE_TRANSITIONS.find((d) => d.toLowerCase() === clip(s, 40).toLowerCase()) ?? "Fade";

function planLines(slides: PlannedSlide[]) {
  return slides.map((s, i) => `${i + 1}. ${s.title.trim()} [${s.direction.trim()}] ${clip(s.content, 300)}`).join("\n");
}

export function planPrompt(b: { mode: string; count?: number; slides: PlannedSlide[]; at?: number; topic?: string }) {
  const base = `You are Iris, a presentation planner for OctoPilot AI. You plan student presentations slide by slide before a designer builds them.
You must respond with ONLY valid JSON — no markdown, no explanation, no extra text.

Each slide must have:
- "title": a short, specific slide title (at most 8 words)
- "content": what the slide shows, in 1-3 short sentences: the key point, and the facts, numbers or examples on it. Never invent statistics, quotes or sources; describe what to show instead.
- "direction": the layout, exactly one of ${quoted(SLIDE_DIRECTIONS)}

Respond in exactly this JSON format:
{ "slides": [ { "title": "...", "content": "...", "direction": "..." } ] }`;
  if (b.mode === "single") {
    const at = (b.at ?? b.slides.length) + 1;
    const about = b.topic?.trim() ? `The user wants it to be about: "${clip(b.topic, 300)}".` : "Make it the slide that best fits this place in the deck.";
    return `${base}\n\nGenerate exactly 1 slide, for position ${at} in the deck. ${about}\nIt must fit with the slides around it and not repeat them.`;
  }
  const n = Math.min(MAX_SLIDES, Math.max(3, Math.round(b.count ?? 8)));
  return `${base}\n\nGenerate exactly ${n} slides, in presentation order: a title slide first, then the body, then a closing slide (a summary, a question to the audience, or sources when the deck uses them).\nVary the layouts; use "Title" only for the first slide and section openers.`;
}

export function planMessage(prompt: string, slides: PlannedSlide[]) {
  return slides.length ? `The presentation:\n${clip(prompt, MAX_PROMPT)}\n\nThe plan so far:\n${planLines(slides)}` : `The presentation:\n${clip(prompt, MAX_PROMPT)}`;
}

function parseLoose(raw: string): unknown {
  const text = raw.trim().replace(/^```(?:json|JSON)?\s*/, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(text);
  } catch {
    const a = text.indexOf("{");
    const z = text.lastIndexOf("}");
    if (a >= 0 && z > a) {
      try {
        return JSON.parse(text.slice(a, z + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function rows(v: unknown, key: string): Record<string, unknown>[] {
  const list = Array.isArray(v) ? v : v && typeof v === "object" ? (v as Record<string, unknown>)[key] : null;
  return Array.isArray(list) ? (list.filter((r) => r && typeof r === "object") as Record<string, unknown>[]) : [];
}

export function parsePlan(raw: string): PlannedSlide[] {
  const v = parseLoose(raw);
  if (v === null) throw new GuidedError("The plan wasn't readable. Try again.", 502);
  return rows(v, "slides")
    .map((r) => ({ title: clip(r.title, 120), content: clip(r.content, 800), direction: directionOf(r.direction) }))
    .filter((s) => s.title)
    .slice(0, MAX_SLIDES);
}

const toneOf = (s: unknown) => SCRIPT_TONES.find((t) => t.toLowerCase() === clip(s, 20).toLowerCase()) ?? "Friendly";

export function scriptsPrompt(b: { slides: PlannedSlide[]; tone?: string; only?: number; length?: string; current?: string }) {
  const tone = {
    Formal: "formal and precise, like a strong academic talk",
    Energetic: "energetic and lively, with short punchy sentences",
    Friendly: "friendly and natural, like a confident student talking to classmates",
  }[toneOf(b.tone)];
  const base = `You are Iris, a presentation coach for OctoPilot AI. You write what the speaker says on each slide, and pick how each slide comes in.
You must respond with ONLY valid JSON — no markdown, no explanation, no extra text.

For each slide:
- "script": the words the speaker says, in the first person, ${tone}. About 60-110 words for a content slide, 25-50 for the title and closing slides. Spoken language: no bullet points, no stage directions, no headings. Never invent statistics, quotes or sources that are not in the slide's content.
- "transition": how the slide comes in, exactly one of ${quoted(SLIDE_TRANSITIONS)}. Keep one calm default for the deck (usually "Fade" or "Push"); use "Morph" only when a slide continues the previous one's picture or number, "Zoom" for a big reveal; at most two kinds besides the default. The first slide's transition is "Fade".

Respond in exactly this JSON format:
{ "scripts": [ { "script": "...", "transition": "..." } ] }`;
  if (typeof b.only === "number") {
    const how =
      b.length === "shorter"
        ? `Make it clearly shorter (about half) than the current script, keeping its best lines:\n"${clip(b.current, 1500)}"`
        : b.length === "longer"
          ? `Make it clearly longer (about half again) than the current script, adding an example or a link to the next slide:\n"${clip(b.current, 1500)}"`
          : "Write a fresh take.";
    return `${base}\n\nWrite exactly 1 script, for slide ${b.only + 1} only. ${how}`;
  }
  return `${base}\n\nWrite exactly ${b.slides.length} scripts, one per slide, in order. Let each script lead into the next slide.`;
}

export function scriptsMessage(prompt: string, slides: PlannedSlide[]) {
  return `The presentation:\n${clip(prompt, MAX_PROMPT)}\n\nThe slides:\n${planLines(slides)}`;
}

export function parseScripts(raw: string, want: number) {
  const v = parseLoose(raw);
  if (v === null) throw new GuidedError("The scripts weren't readable. Try again.", 502);
  const out = rows(v, "scripts")
    .slice(0, want)
    .map((r) => ({ script: clip(r.script, 1500), transition: transitionOf(r.transition) }));
  if (out.length < want || out.some((s) => !s.script)) throw new GuidedError("Some scripts came back empty. Try again.", 502);
  return out;
}

/** One JSON answer from the secondary model (Lily's). */
export async function askIris(system: string, user: string, temperature: number) {
  const { apiKey, model } = await getOpenRouterConfig("secondary");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 110_000);
  try {
    const res = await fetch(OPENROUTER_API_URL, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, "HTTP-Referer": "https://octopilotai.com", "X-Title": "OctoPilot AI" },
      body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature, response_format: { type: "json_object" } }),
    });
    if (!res.ok) {
      console.error("[Iris] OpenRouter error:", res.status, await res.text().catch(() => ""));
      throw new GuidedError("The planner is busy. Try again in a moment.", 502);
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new GuidedError("No answer came back. Try again.", 502);
    return content;
  } catch (e) {
    if (e instanceof GuidedError) throw e;
    throw new GuidedError(controller.signal.aborted ? "That took too long. Try again." : "Couldn't reach the planner. Try again.", 502);
  } finally {
    clearTimeout(timer);
  }
}

/** Slides from a request body, kept to the plan's shape. */
export function slidesFrom(v: unknown): PlannedSlide[] {
  return (Array.isArray(v) ? v : [])
    .filter((s) => s && typeof s === "object")
    .map((s) => ({ title: clip((s as PlannedSlide).title, 120), content: clip((s as PlannedSlide).content, 800), direction: directionOf((s as PlannedSlide).direction) }));
}
