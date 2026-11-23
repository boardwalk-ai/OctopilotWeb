import { NextRequest, NextResponse } from "next/server";
import { MAX_SLIDES } from "@/lib/guidedSlides";
import { requireOctoSlidesUser } from "@/server/octoslides/auth";
import { askIris, GuidedError, parsePlan, planMessage, planPrompt, slidesFrom } from "@/server/octoslides/guided";

export const dynamic = "force-dynamic";

/**
 * POST { prompt, mode: "auto" | "single", count?, slides?, at?, topic? } -> { slides }
 * A plan for the whole deck, or one slide (slide by slide, or a rewrite).
 */
export async function POST(request: NextRequest) {
  const auth = await requireOctoSlidesUser(request);
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const mode = body?.mode === "single" ? "single" : body?.mode === "auto" || body?.mode === undefined ? "auto" : null;
  if (!prompt) return NextResponse.json({ error: "Say what the presentation is about." }, { status: 400 });
  if (!mode) return NextResponse.json({ error: "Unknown plan mode." }, { status: 400 });
  const slides = slidesFrom(body?.slides);
  const at = typeof body?.at === "number" ? Math.max(0, Math.floor(body.at)) : undefined;
  if (mode === "single" && at === undefined && slides.length >= MAX_SLIDES) {
    return NextResponse.json({ error: `A deck can have up to ${MAX_SLIDES} slides.` }, { status: 400 });
  }
  try {
    const raw = await askIris(
      planPrompt({ mode, count: typeof body?.count === "number" ? body.count : undefined, slides, at, topic: typeof body?.topic === "string" ? body.topic : "" }),
      planMessage(prompt, slides),
      0.6,
    );
    const planned = parsePlan(raw);
    const out = mode === "single" ? planned.slice(0, 1) : planned;
    if (!out.length) return NextResponse.json({ error: "No plan came back. Try again." }, { status: 502 });
    return NextResponse.json({ slides: out });
  } catch (e) {
    const status = e instanceof GuidedError ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong. Try again." }, { status });
  }
}
