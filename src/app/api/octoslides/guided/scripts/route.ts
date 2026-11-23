import { NextRequest, NextResponse } from "next/server";
import { MAX_SLIDES } from "@/lib/guidedSlides";
import { requireOctoSlidesUser } from "@/server/octoslides/auth";
import { askIris, GuidedError, parseScripts, scriptsMessage, scriptsPrompt, slidesFrom } from "@/server/octoslides/guided";

export const dynamic = "force-dynamic";

/**
 * POST { prompt, slides, tone, only?, length?, current? } -> { scripts: [{ script, transition }] }
 * What to say on every slide (or just slide `only`, maybe "shorter" or "longer").
 */
export async function POST(request: NextRequest) {
  const auth = await requireOctoSlidesUser(request);
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const slides = slidesFrom(body?.slides);
  const only = typeof body?.only === "number" ? Math.floor(body.only) : undefined;
  if (!slides.length) return NextResponse.json({ error: "Plan the slides first." }, { status: 400 });
  if (slides.length > MAX_SLIDES) return NextResponse.json({ error: `A deck can have up to ${MAX_SLIDES} slides.` }, { status: 400 });
  if (only !== undefined && (only < 0 || only >= slides.length)) return NextResponse.json({ error: "That slide isn't in the plan." }, { status: 400 });
  try {
    const raw = await askIris(
      scriptsPrompt({ slides, tone: String(body?.tone ?? ""), only, length: String(body?.length ?? ""), current: String(body?.current ?? "") }),
      scriptsMessage(prompt, slides),
      0.7,
    );
    const out = parseScripts(raw, only === undefined ? slides.length : 1);
    // the first slide simply appears
    if (only === undefined || only === 0) out[0].transition = "Fade";
    return NextResponse.json({ scripts: out });
  } catch (e) {
    const status = e instanceof GuidedError ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong. Try again." }, { status });
  }
}
