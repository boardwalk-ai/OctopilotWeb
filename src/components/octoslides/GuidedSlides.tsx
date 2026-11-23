"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { fetchWithUserAuthorization } from "@/services/authenticatedFetch";
import { OCTOSLIDES_THEMES } from "@/lib/octoslidesThemes";
import {
  EMPTY_DRAFT,
  MAX_REQUEST,
  MAX_SLIDES,
  SCRIPT_TONES,
  SLIDE_DIRECTIONS,
  SLIDE_TRANSITIONS,
  deckRequest,
  draftTitle,
  plannedLength,
  shownSlides,
  slideId,
  spokenLength,
  spokenSeconds,
  type GuidedSlide,
  type GuidedStep,
  type SlidesDraft,
} from "@/lib/guidedSlides";

/**
 * Guided slides: what the presentation is about → the slide plan → script and
 * transitions → OctoSlides makes the deck. The draft is kept in this browser;
 * the deck itself is an ordinary OctoSlides deck (shared with the app).
 */

const Presenter = dynamic(() => import("@/components/octoslides/Presenter"), { ssr: false });

const RUNS = "/api/octoslides/runs";
const STORE = "octoslides.guided.draft";
const STEPS: Array<{ id: GuidedStep; label: string }> = [
  { id: "start", label: "Request" },
  { id: "plan", label: "Slide plan" },
  { id: "scripts", label: "Script" },
  { id: "make", label: "Make" },
];
const STAGES = ["Following your slide plan", "Finding pictures", "Building the slides", "Checking each slide", "Adding your transitions and scripts"];
const stageOf = (tool: string) =>
  ({ outline_deck: 0, list_my_documents: 0, read_document: 0, search_document: 0, search_images: 1, fetch_image: 1, generate_image: 1, write_file: 2, edit_file: 2, run_script: 2, validate_deck: 2, read_file: 2, list_files: 2, render_slides: 3, critique_slides: 3, deck_text: 3, refresh_deck: 4, finish: 4 })[tool];

type Theme = (typeof OCTOSLIDES_THEMES)[number];
const themeBy = (name: string): Theme => OCTOSLIDES_THEMES.find((t) => t.name === name) ?? OCTOSLIDES_THEMES[1];

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithUserAuthorization(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Couldn't reach Octopilot. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data as T;
}

function loadDraft(): SlidesDraft {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return EMPTY_DRAFT;
    const d = JSON.parse(raw) as SlidesDraft;
    return { ...EMPTY_DRAFT, ...d, slides: Array.isArray(d.slides) ? d.slides : [] };
  } catch {
    return EMPTY_DRAFT;
  }
}

function saveDraft(d: SlidesDraft) {
  try {
    localStorage.setItem(STORE, JSON.stringify(d));
  } catch {
    // kept for this visit only
  }
}

const plan = (s: GuidedSlide) => ({ title: s.title, content: s.content, direction: s.direction });

function luminance(hex: string) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A sketch of a slide in the theme's colors, in roughly its layout. */
function Sketch({ theme, direction, index, title, big }: { theme: Theme; direction: string; index: number; title?: string; big?: boolean }) {
  const sorted = [...theme.colors].sort((x, y) => luminance(x) - luminance(y));
  const dark = `#${sorted[0]}`;
  const light = `#${sorted[2]}`;
  const accent = `#${theme.colors[1] === sorted[0] ? theme.colors[0] : theme.colors[1]}`;
  const title1 = direction === "Title" || index === 0;
  const bg = title1 ? dark : light;
  const ink = title1 ? light : dark;
  const bar = (top: string, w: string, h = "7%", o = 0.7, left = "8%") => <div className="absolute rounded-sm" style={{ top, left, width: w, height: h, background: ink, opacity: o }} />;
  return (
    <div className="relative aspect-[16/9] w-full overflow-hidden" style={{ background: bg, borderRadius: big ? 12 : 6 }}>
      {title1 ? (
        <>
          <div className="absolute inset-y-0 right-0 w-[32%]" style={{ background: accent }} />
          {bar("38%", "44%", "10%", 1)}
          {bar("54%", "30%", "5%", 0.6)}
        </>
      ) : (
        <>
          {bar("10%", "46%", "8%", 1)}
          {direction === "Big number" && <div className="absolute left-[8%] top-[32%] h-[30%] w-[34%] rounded" style={{ background: accent }} />}
          {direction === "Chart" &&
            [0.3, 0.5, 0.4, 0.65, 0.55].map((h, i) => <div key={i} className="absolute bottom-[12%] w-[9%] rounded-t" style={{ left: `${10 + i * 15}%`, height: `${h * 70}%`, background: i === 3 ? accent : ink, opacity: i === 3 ? 1 : 0.35 }} />)}
          {direction === "Compare" && [0, 1].map((i) => <div key={i} className="absolute top-[30%] h-[55%] w-[38%] rounded" style={{ left: `${8 + i * 46}%`, background: accent, opacity: 0.25 + i * 0.3 }} />)}
          {direction === "Timeline" && (
            <>
              <div className="absolute left-[8%] right-[8%] top-[55%] h-[2%]" style={{ background: ink, opacity: 0.5 }} />
              {[0, 1, 2, 3].map((i) => <div key={i} className="absolute top-[50%] h-[12%] w-[6.75%] rounded-full" style={{ left: `${12 + i * 22}%`, background: accent }} />)}
            </>
          )}
          {direction === "Image + text" && (
            <>
              <div className="absolute right-[6%] top-[26%] h-[62%] w-[40%] rounded" style={{ background: accent }} />
              {bar("34%", "40%", "5%")}
              {bar("46%", "34%", "5%", 0.5)}
            </>
          )}
          {direction === "Quote" && (
            <>
              <div className="absolute left-[8%] top-[28%] text-[2em] leading-none" style={{ color: accent }}>“</div>
              {bar("44%", "70%", "6%")}
              {bar("56%", "50%", "6%", 0.5)}
            </>
          )}
          {(direction === "Bullets" || !SLIDE_DIRECTIONS.includes(direction as (typeof SLIDE_DIRECTIONS)[number])) &&
            [0, 1, 2].map((i) => (
              <div key={i}>
                <div className="absolute left-[8%] h-[5%] w-[3%] rounded-full" style={{ top: `${34 + i * 16}%`, background: accent }} />
                {bar(`${34 + i * 16}%`, "46%", "5%", 0.6, "14%")}
              </div>
            ))}
        </>
      )}
      {title && big && (
        <div className="absolute bottom-[6%] left-[8%] right-[8%] truncate text-[clamp(11px,1.6vw,18px)] font-medium" style={{ color: ink }}>
          {title}
        </div>
      )}
    </div>
  );
}

/** Two slides, the second coming in with `transition`; plays again when `play` changes. */
function TransitionStage({ transition, theme, from, to, title, play }: { transition: string; theme: Theme; from: GuidedSlide | null; to: GuidedSlide; title: string; play: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const frames: Record<string, Keyframe[]> = {
      Fade: [{ opacity: 0 }, { opacity: 1 }],
      Push: [{ transform: "translateX(100%)" }, { transform: "none" }],
      Wipe: [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }],
      Cover: [{ transform: "translateY(100%)" }, { transform: "none" }],
      Zoom: [{ transform: "scale(.4)", opacity: 0 }, { transform: "none", opacity: 1 }],
      Dissolve: [{ opacity: 0 }, { opacity: 1 }],
      Morph: [{ transform: "scale(.55,.35) translate(-40%,-60%)", borderRadius: "30px" }, { transform: "none", borderRadius: "12px" }],
      None: [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }],
    };
    const outgoing = el.previousElementSibling as HTMLElement | null;
    const a = el.animate(frames[transition] ?? frames.Fade, { duration: 850, easing: transition === "Dissolve" ? "steps(6)" : "cubic-bezier(.2,.8,.2,1)" });
    const b = transition === "Push" && outgoing ? outgoing.animate([{ transform: "none" }, { transform: "translateX(-100%)" }], { duration: 850, easing: "cubic-bezier(.2,.8,.2,1)" }) : null;
    return () => {
      a.cancel();
      b?.cancel();
    };
  }, [transition, play]);
  return (
    <div className="relative overflow-hidden rounded-xl" style={{ background: "var(--md-surface-container-lowest)" }} aria-label={`${transition} transition preview`}>
      <div className="absolute inset-0">{from ? <Sketch theme={theme} direction={from.direction} index={1} big /> : <div className="h-full w-full" style={{ background: "var(--md-surface-container)" }} />}</div>
      <div ref={ref} className="relative">
        <Sketch theme={theme} direction={to.direction} index={from ? 1 : 0} title={title} big />
      </div>
    </div>
  );
}

function Pill({ children, onClick, on, busy, title, disabled }: { children: ReactNode; onClick?: () => void; on?: boolean; busy?: boolean; title?: string; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy} title={title} aria-pressed={on} className={`state chip has-icon ${on ? "selected" : ""}`} style={on ? { background: "var(--md-secondary-container)", color: "var(--md-on-secondary-container)" } : undefined}>
      {busy && <span className="progress-circular !h-4 !w-4" aria-hidden="true" />}
      {children}
    </button>
  );
}

function Primary({ children, onClick, busy, busyLabel, disabled }: { children: ReactNode; onClick: () => void; busy?: boolean; busyLabel?: string; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy} className="state btn btn-filled has-icon !h-11 !px-6">
      {busy ? (
        <>
          <span className="progress-circular !h-4 !w-4" aria-hidden="true" />
          {busyLabel}
        </>
      ) : (
        <>
          {children}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M5 12h14m-6-6 6 6-6 6" />
          </svg>
        </>
      )}
    </button>
  );
}

const Label = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="mb-1.5 mt-4 flex items-baseline justify-between">
    <span className="t-label-l on-variant">{children}</span>
    {right && <span className="t-label-m on-variant">{right}</span>}
  </div>
);

const field = "w-full rounded-[var(--md-shape-m)] px-3 py-2.5 t-body-m outline-none focus:ring-2 focus:ring-[var(--md-primary)]";
const fieldStyle = { background: "var(--md-surface-container-high)", color: "var(--md-on-surface)" };

export default function GuidedSlides({ onExit, onOpenDeck }: { onExit: () => void; onOpenDeck: (runId: string) => void }) {
  const [draft, setDraftState] = useState<SlidesDraft>(EMPTY_DRAFT);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<null | "plan" | "add" | "scripts">(null);
  const [busySlides, setBusySlides] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [play, setPlay] = useState(0);
  const [addTopic, setAddTopic] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const draftRef = useRef(draft);

  useEffect(() => {
    const t = setTimeout(() => {
      const d = loadDraft();
      draftRef.current = d;
      setDraftState(d);
      setLoaded(true);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  /** Every change is the latest draft plus `f`, saved at once. */
  const edit = useCallback((f: (d: SlidesDraft) => SlidesDraft) => {
    const next = f(draftRef.current);
    draftRef.current = next;
    setDraftState(next);
    saveDraft(next);
  }, []);

  const fail = (e: unknown) => setNotice(e instanceof Error ? e.message : "Something went wrong. Try again.");
  const shown = useMemo(() => shownSlides(draft), [draft]);
  const theme = themeBy(draft.theme);
  const stepIndex = STEPS.findIndex((s) => s.id === draft.step);
  const go = (step: GuidedStep) => {
    setNotice(null);
    edit((d) => ({ ...d, step }));
  };
  const selected = draft.slides.find((s) => s.id === sel) ?? draft.slides[0] ?? null;
  const selectedShown = shown.find((s) => s.id === sel) ?? shown[0] ?? null;

  // ── step 1 → 2 ──
  const startPlanning = async () => {
    const d = draftRef.current;
    if (!d.prompt.trim()) return setNotice("Say what the presentation is about.");
    setNotice(null);
    if (d.mode === "slideBySlide") return go("plan");
    setBusy("plan");
    try {
      const r = await post<{ slides: Array<Omit<GuidedSlide, "id" | "script" | "transition">> }>("/api/octoslides/guided/plan", { prompt: d.prompt, mode: "auto", count: d.count });
      const slides = r.slides.map((s) => ({ ...s, id: slideId(), script: "", transition: "Fade" }));
      setSel(slides[0]?.id ?? null);
      edit((x) => ({ ...x, slides, step: "plan", count: slides.length }));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const replan = async () => {
    const d = draftRef.current;
    if (d.slides.length && !window.confirm("Plan the deck again? Every slide is planned afresh and your edits to this plan are replaced.")) return;
    setBusy("plan");
    setNotice(null);
    try {
      const n = Math.min(MAX_SLIDES, Math.max(3, shownSlides(d).length || d.count));
      const r = await post<{ slides: Array<Omit<GuidedSlide, "id" | "script" | "transition">> }>("/api/octoslides/guided/plan", { prompt: d.prompt, mode: "auto", count: n });
      const slides = r.slides.map((s) => ({ ...s, id: slideId(), script: "", transition: "Fade" }));
      setSel(slides[0]?.id ?? null);
      edit((x) => ({ ...x, slides, count: slides.length }));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const addSlide = async (topic: string) => {
    const d = draftRef.current;
    if (d.slides.length >= MAX_SLIDES) return setNotice(`A deck can have up to ${MAX_SLIDES} slides.`);
    setAddTopic(null);
    setBusy("add");
    setNotice(null);
    try {
      const r = await post<{ slides: Array<Omit<GuidedSlide, "id" | "script" | "transition">> }>("/api/octoslides/guided/plan", {
        prompt: d.prompt,
        mode: "single",
        slides: d.slides.map(plan),
        at: d.slides.length,
        topic,
      });
      const s = { ...r.slides[0], id: slideId(), script: "", transition: "Fade" };
      setSel(s.id);
      edit((x) => ({ ...x, slides: [...x.slides, s] }));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const update = (id: string, f: (s: GuidedSlide) => GuidedSlide) => edit((d) => ({ ...d, slides: d.slides.map((s) => (s.id === id ? f(s) : s)) }));
  const withBusy = async (id: string, job: () => Promise<void>) => {
    setBusySlides((b) => [...b, id]);
    setNotice(null);
    try {
      await job();
    } catch (e) {
      fail(e);
    } finally {
      setBusySlides((b) => b.filter((x) => x !== id));
    }
  };

  const rewriteSlide = (id: string) =>
    withBusy(id, async () => {
      const d = draftRef.current;
      const at = d.slides.findIndex((s) => s.id === id);
      const r = await post<{ slides: Array<Omit<GuidedSlide, "id" | "script" | "transition">> }>("/api/octoslides/guided/plan", {
        prompt: d.prompt,
        mode: "single",
        slides: d.slides.map(plan),
        at,
        topic: d.slides[at]?.title ?? "",
      });
      const s = r.slides[0];
      update(id, (x) => ({ ...x, title: s.title, content: s.content, direction: s.direction }));
    });

  const move = (from: string, to: string) =>
    edit((d) => {
      const list = [...d.slides];
      const a = list.findIndex((s) => s.id === from);
      const b = list.findIndex((s) => s.id === to);
      if (a < 0 || b < 0 || a === b) return d;
      list.splice(b, 0, list.splice(a, 1)[0]);
      return { ...d, slides: list };
    });

  // ── step 2 → 3 ──
  const writeScripts = async (advance: boolean) => {
    const d = draftRef.current;
    const slides = shownSlides(d);
    if (!slides.length) return setNotice("Add a slide first.");
    if (slides.some((s) => !s.title.trim())) return setNotice("Give every slide a title first.");
    setBusy("scripts");
    setNotice(null);
    try {
      const r = await post<{ scripts: Array<{ script: string; transition: string }> }>("/api/octoslides/guided/scripts", { prompt: d.prompt, slides: slides.map(plan), tone: d.tone });
      const byId = new Map(slides.map((s, i) => [s.id, r.scripts[i]]));
      setSel(slides[0].id);
      edit((x) => ({
        ...x,
        step: advance ? "scripts" : x.step,
        slides: x.slides.map((s) => {
          const w = byId.get(s.id);
          return w ? { ...s, script: w.script, transition: w.transition } : s;
        }),
      }));
      setPlay((p) => p + 1);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const rewriteScript = (id: string, length: "" | "shorter" | "longer") =>
    withBusy(id, async () => {
      const d = draftRef.current;
      const slides = shownSlides(d);
      const only = slides.findIndex((s) => s.id === id);
      const r = await post<{ scripts: Array<{ script: string }> }>("/api/octoslides/guided/scripts", {
        prompt: d.prompt,
        slides: slides.map(plan),
        tone: d.tone,
        only,
        length,
        current: slides[only]?.script ?? "",
      });
      update(id, (x) => ({ ...x, script: r.scripts[0].script }));
    });

  // ── step 3 → 4 ──
  const make = () => {
    const d = draftRef.current;
    const slides = shownSlides(d);
    if (!slides.length) return setNotice("Add a slide first.");
    if (slides.some((s) => !s.script.trim())) return setNotice("Every slide needs a script. Write the missing ones first.");
    if (deckRequest(d).length > MAX_REQUEST) return setNotice("The scripts are too long for one deck. Shorten a few, or hide a slide.");
    setNotice(null);
    edit((x) => ({ ...x, step: "make", runId: undefined }));
  };

  if (!loaded) return <div className="flex-1" />;

  const header = (
    <div className="flex h-14 shrink-0 items-center gap-2 px-4" style={{ borderBottom: "1px solid var(--md-outline-variant)" }}>
      <button type="button" onClick={onExit} className="state icon-btn" aria-label="Back to the designer chat" title="Back to the designer chat">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M19 12H5m6-6-6 6 6 6" />
        </svg>
      </button>
      <div className="min-w-0">
        <div className="t-title-m">Guided slides</div>
      </div>
      <nav className="mx-auto flex items-center gap-1" aria-label="Steps">
        {STEPS.map((s, i) => {
          const reachable = i <= stepIndex;
          const on = s.id === draft.step;
          return (
            <button
              key={s.id}
              type="button"
              disabled={!reachable || !!busy}
              onClick={() => go(s.id)}
              aria-current={on ? "step" : undefined}
              className="state flex items-center gap-2 rounded-full px-3 py-1.5 t-label-l transition-colors"
              style={{ background: on ? "var(--md-surface-container-high)" : "transparent", color: on ? "var(--md-on-surface)" : "var(--md-on-surface-variant)", opacity: reachable ? 1 : 0.5 }}
            >
              <span
                className="flex h-5 w-5 items-center justify-center rounded-full text-[11px] transition-colors"
                style={{ background: on ? "var(--md-primary)" : i < stepIndex ? "var(--md-primary-container)" : "transparent", color: on ? "var(--md-on-primary)" : "var(--md-on-primary-container)", border: on || i < stepIndex ? "none" : "1px solid var(--md-outline)" }}
              >
                {i < stepIndex ? "✓" : i + 1}
              </span>
              {s.label}
            </button>
          );
        })}
      </nav>
      <div className="w-[120px]" />
    </div>
  );

  const noticeBar = notice && (
    <div className="enter mx-auto mt-3 flex w-[min(720px,calc(100%-32px))] items-start gap-3 rounded-[var(--md-shape-m)] px-4 py-3" role="alert" style={{ background: "var(--md-error-container)", color: "var(--md-on-error-container)" }}>
      <p className="t-body-m flex-1">{notice}</p>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="state icon-btn !h-6 !w-6" style={{ color: "var(--md-on-error-container)" }}>
        ×
      </button>
    </div>
  );

  // ── the steps ──
  let body: ReactNode;
  if (draft.step === "start") {
    const full = draft.mode === "full";
    body = (
      <div key="start" className="enter flex-1 overflow-y-auto">
        <div className="mx-auto w-[min(640px,calc(100%-32px))] py-8">
          <h2 className="t-headline-s">Plan your slides</h2>
          <p className="t-body-m on-variant mt-1">Say what you&apos;re presenting. You check every slide and its script before anything is made.</p>
          <textarea
            value={draft.prompt}
            onChange={(e) => edit((d) => ({ ...d, prompt: e.target.value }))}
            maxLength={8000}
            rows={4}
            placeholder="A 6-minute history talk on Bagan's temples for my class"
            className={`${field} mt-5 resize-none`}
            style={fieldStyle}
            aria-label="What the presentation is about"
          />
          <Label>How to plan</Label>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["full", "Full deck", "Every slide planned for you"],
                ["slideBySlide", "Slide by slide", "Add each slide yourself"],
              ] as const
            ).map(([mode, title, hint]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={draft.mode === mode}
                onClick={() => edit((d) => ({ ...d, mode }))}
                className="state rounded-[var(--md-shape-l)] p-4 text-left transition-colors"
                style={draft.mode === mode ? { background: "var(--md-primary-container)", color: "var(--md-on-primary-container)" } : { background: "var(--md-surface-container-low)", border: "1px solid var(--md-outline-variant)" }}
              >
                <div className="t-title-s">{title}</div>
                <div className="t-body-s" style={{ opacity: 0.8 }}>
                  {hint}
                </div>
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-6">
            <div style={{ visibility: full ? "visible" : "hidden" }}>
              <Label right={`${draft.count} · ${plannedLength(draft.count)}`}>Slides</Label>
              <input type="range" min={3} max={MAX_SLIDES} step={1} value={draft.count} onChange={(e) => edit((d) => ({ ...d, count: Number(e.target.value) }))} className="w-full accent-[var(--md-primary)]" aria-label="Number of slides" />
            </div>
            <div>
              <Label>Script tone</Label>
              <div className="flex flex-wrap gap-2">
                {SCRIPT_TONES.map((t) => (
                  <Pill key={t} on={draft.tone === t} onClick={() => edit((d) => ({ ...d, tone: t }))}>
                    {t}
                  </Pill>
                ))}
              </div>
            </div>
          </div>
          <Label>Theme</Label>
          <div className="grid grid-cols-5 gap-3">
            {OCTOSLIDES_THEMES.map((t) => (
              <button key={t.name} type="button" onClick={() => edit((d) => ({ ...d, theme: t.name }))} aria-pressed={draft.theme === t.name} className="group text-left" title={t.description}>
                <div className="rounded-[10px] p-[3px] transition-[box-shadow,transform] duration-200 group-hover:-translate-y-0.5" style={{ boxShadow: draft.theme === t.name ? "0 0 0 2px var(--md-primary)" : "none" }}>
                  <Sketch theme={t} direction="Title" index={0} />
                </div>
                <div className="t-label-m mt-1.5 truncate" style={{ color: draft.theme === t.name ? "var(--md-primary)" : "var(--md-on-surface-variant)" }}>
                  {t.name}
                </div>
              </button>
            ))}
          </div>
          <div className="mt-8 flex justify-end">
            <Primary onClick={() => void startPlanning()} busy={busy === "plan"} busyLabel={`Planning ${draft.count} slides…`}>
              {full ? "Plan slides" : "Start planning"}
            </Primary>
          </div>
        </div>
      </div>
    );
  } else if (draft.step === "plan") {
    const busySel = selected ? busySlides.includes(selected.id) : false;
    body = (
      <div key="plan" className="enter grid min-h-0 flex-1 grid-cols-[300px_1fr]">
        <aside className="flex min-h-0 flex-col" style={{ background: "var(--md-surface)", borderRight: "1px solid var(--md-outline-variant)" }}>
          <div className="px-4 pb-2 pt-4">
            <div className="flex items-baseline justify-between">
              <h2 className="t-title-m">Slide plan</h2>
              <span className="t-body-s on-variant">
                {shown.length} slides · {plannedLength(shown.length)}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Pill onClick={() => void replan()} busy={busy === "plan"} disabled={!!busy}>
                Auto plan
              </Pill>
              <select value={draft.theme} onChange={(e) => edit((d) => ({ ...d, theme: e.target.value }))} className="state chip cursor-pointer" aria-label="Theme" style={{ background: "transparent", color: "inherit" }}>
                {OCTOSLIDES_THEMES.map((t) => (
                  <option key={t.name} value={t.name} style={{ background: "#1f1d1d" }}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <ol className="min-h-0 flex-1 overflow-y-auto px-3 pb-3" aria-label="Slides">
            {draft.slides.map((s, i) => {
              const n = draft.slides.slice(0, i + 1).filter((x) => !x.hidden).length;
              const isSel = selected?.id === s.id;
              return (
                <li
                  key={s.id}
                  draggable
                  onDragStart={(e: DragEvent) => {
                    setDragging(s.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragging && dragging !== s.id) move(dragging, s.id);
                  }}
                  onDragEnd={() => setDragging(null)}
                  className="group mb-1.5 transition-opacity"
                  style={{ opacity: s.hidden ? 0.45 : dragging === s.id ? 0.6 : 1 }}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setSel(s.id)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setSel(s.id)}
                    className={`state flex items-center gap-3 rounded-[var(--md-shape-m)] p-2 ${busySlides.includes(s.id) ? "os-shimmer" : ""}`}
                    style={{ background: isSel ? "var(--md-surface-container-high)" : "var(--md-surface-container-low)", boxShadow: isSel ? "inset 0 0 0 1.5px var(--md-primary)" : "none" }}
                  >
                    <span className="t-label-m on-variant w-4 text-center">{s.hidden ? "–" : n}</span>
                    <div className="w-[64px] shrink-0">
                      <Sketch theme={theme} direction={s.direction} index={i} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="t-label-l truncate">{s.title || "Untitled slide"}</div>
                      <div className="t-body-s on-variant">{s.direction}</div>
                    </div>
                    <span className="flex opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                      <button type="button" className="state icon-btn !h-7 !w-7" aria-label={s.hidden ? "Show slide" : "Hide slide"} title={s.hidden ? "Show slide" : "Hide slide"} onClick={(e) => (e.stopPropagation(), update(s.id, (x) => ({ ...x, hidden: !x.hidden })))}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                          {s.hidden ? <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" /> : <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />}
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="state icon-btn !h-7 !w-7"
                        aria-label="Delete slide"
                        title="Delete slide"
                        onClick={(e) => {
                          e.stopPropagation();
                          edit((d) => ({ ...d, slides: d.slides.filter((x) => x.id !== s.id) }));
                        }}
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                        </svg>
                      </button>
                    </span>
                  </div>
                </li>
              );
            })}
            {!draft.slides.length && busy !== "add" && (
              <li className="enter px-2 py-6 text-center">
                <div className="t-title-s">Add your first slide</div>
                <div className="t-body-s on-variant mt-1">Say what it is about, or let the planner pick.</div>
              </li>
            )}
            <li className="mt-1">
              {addTopic === null ? (
                <button type="button" onClick={() => setAddTopic("")} disabled={!!busy || draft.slides.length >= MAX_SLIDES} className={`state flex w-full items-center justify-center gap-2 rounded-[var(--md-shape-m)] py-3 t-label-l ${busy === "add" ? "os-shimmer" : ""}`} style={{ border: "1px dashed var(--md-outline)", color: "var(--md-primary)" }}>
                  {busy === "add" ? "Planning a slide…" : "+ Add slide"}
                </button>
              ) : (
                <form
                  className="enter rounded-[var(--md-shape-m)] p-2"
                  style={{ background: "var(--md-surface-container-high)" }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addSlide(addTopic.trim());
                  }}
                >
                  <input autoFocus value={addTopic} onChange={(e) => setAddTopic(e.target.value)} maxLength={300} placeholder="What is it about? (optional)" className={field} style={{ background: "var(--md-surface-container-highest)", color: "var(--md-on-surface)" }} aria-label="What the new slide is about" />
                  <div className="mt-2 flex justify-end gap-2">
                    <button type="button" onClick={() => setAddTopic(null)} className="state btn btn-text !h-8">
                      Cancel
                    </button>
                    <button type="submit" className="state btn btn-filled !h-8">
                      Add slide
                    </button>
                  </div>
                </form>
              )}
            </li>
          </ol>
          {draft.slides.length > 1 && <p className="t-body-s on-variant px-4 pb-3">Drag to reorder · hover a slide to hide or delete it</p>}
        </aside>
        <section className="flex min-h-0 flex-col overflow-y-auto p-6">
          {selected ? (
            <div key={selected.id} className="enter grid flex-1 grid-cols-[minmax(0,1fr)_300px] gap-6">
              <div>
                <div className={busySel ? "os-shimmer rounded-xl" : ""}>
                  <Sketch theme={theme} direction={selected.direction} index={draft.slides.indexOf(selected)} title={selected.title} big />
                </div>
                <p className="t-body-s on-variant mt-2">A sketch of the layout. OctoSlides designs the real slide.</p>
              </div>
              <div>
                <Label>Title</Label>
                <input value={selected.title} disabled={busySel} maxLength={120} onChange={(e) => update(selected.id, (x) => ({ ...x, title: e.target.value }))} className={field} style={fieldStyle} aria-label="Slide title" />
                <Label>Content</Label>
                <textarea value={selected.content} disabled={busySel} maxLength={800} rows={5} onChange={(e) => update(selected.id, (x) => ({ ...x, content: e.target.value }))} className={`${field} resize-none`} style={fieldStyle} aria-label="What the slide shows" />
                <Label>Layout</Label>
                <div className="flex flex-wrap gap-1.5">
                  {SLIDE_DIRECTIONS.map((dir) => (
                    <Pill key={dir} on={selected.direction === dir} disabled={busySel} onClick={() => update(selected.id, (x) => ({ ...x, direction: dir }))}>
                      {dir}
                    </Pill>
                  ))}
                </div>
                <div className="mt-4">
                  <Pill busy={busySel} onClick={() => void rewriteSlide(selected.id)}>
                    Rewrite this slide
                  </Pill>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1" />
          )}
          <div className="mt-6 flex justify-end">
            <Primary onClick={() => void writeScripts(true)} busy={busy === "scripts"} busyLabel={`Writing ${shown.length} scripts…`} disabled={!!busy && busy !== "scripts"}>
              Write scripts
            </Primary>
          </div>
        </section>
      </div>
    );
  } else if (draft.step === "scripts") {
    const s = selectedShown;
    const i = s ? shown.indexOf(s) : -1;
    const seconds = shown.reduce((a, x) => a + spokenSeconds(x.script), 0);
    const busyS = s ? busySlides.includes(s.id) || busy === "scripts" : false;
    body = (
      <div key="scripts" className="enter grid min-h-0 flex-1 grid-cols-[300px_1fr]">
        <aside className="flex min-h-0 flex-col" style={{ background: "var(--md-surface)", borderRight: "1px solid var(--md-outline-variant)" }}>
          <div className="px-4 pb-2 pt-4">
            <h2 className="t-title-m">Script and transitions</h2>
            <p className="t-body-s on-variant">
              {shown.length} slides · {spokenLength(seconds)} spoken
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Pill busy={busy === "scripts"} onClick={() => void writeScripts(false)}>
                Rewrite all
              </Pill>
              <select
                value={draft.tone}
                onChange={(e) => {
                  edit((d) => ({ ...d, tone: e.target.value }));
                  if (window.confirm(`Rewrite every script in a ${e.target.value.toLowerCase()} tone? Your edits to the scripts are replaced.`)) void writeScripts(false);
                }}
                className="state chip cursor-pointer"
                aria-label="Script tone"
                style={{ background: "transparent", color: "inherit" }}
              >
                {SCRIPT_TONES.map((t) => (
                  <option key={t} value={t} style={{ background: "#1f1d1d" }}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <ol className="min-h-0 flex-1 overflow-y-auto px-3 pb-3" aria-label="Storyboard">
            {shown.map((x, k) => (
              <li key={x.id}>
                {k > 0 && (
                  <div className="t-label-s on-variant my-1 ml-7 flex items-center gap-1.5">
                    ↓
                    <span className="rounded-full px-2 py-0.5" style={{ background: "var(--md-secondary-container)", color: "var(--md-on-secondary-container)" }}>
                      {x.transition}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSel(x.id);
                    setPlay((p) => p + 1);
                  }}
                  className={`state w-full rounded-[var(--md-shape-m)] p-2.5 text-left ${busySlides.includes(x.id) || busy === "scripts" ? "os-shimmer" : ""}`}
                  style={{ background: s?.id === x.id ? "var(--md-surface-container-high)" : "var(--md-surface-container-low)", boxShadow: s?.id === x.id ? "inset 0 0 0 1.5px var(--md-primary)" : "none" }}
                >
                  <div className="flex items-baseline gap-2">
                    <span className="t-label-m on-variant w-4">{k + 1}</span>
                    <span className="t-label-l min-w-0 flex-1 truncate">{x.title}</span>
                    <span className="t-label-s on-variant">{spokenLength(spokenSeconds(x.script))}</span>
                  </div>
                  <p className="t-body-s on-variant ml-6 mt-0.5 line-clamp-2" style={x.script ? undefined : { color: "var(--md-error)" }}>
                    {x.script || "No script yet"}
                  </p>
                </button>
              </li>
            ))}
          </ol>
        </aside>
        <section className="flex min-h-0 flex-col overflow-y-auto p-6">
          {s && (
            <div key={s.id} className="enter grid flex-1 grid-cols-[minmax(0,1fr)_320px] gap-6">
              <div>
                <TransitionStage transition={s.transition} theme={theme} from={i > 0 ? shown[i - 1] : null} to={s} title={s.title} play={play} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Pill onClick={() => setPlay((p) => p + 1)}>Replay</Pill>
                  <Pill
                    onClick={() => {
                      edit((d) => ({ ...d, slides: d.slides.map((x) => ({ ...x, transition: s.transition })) }));
                      setPlay((p) => p + 1);
                    }}
                    title={`Use ${s.transition} for every slide`}
                  >
                    {s.transition} for all
                  </Pill>
                </div>
              </div>
              <div>
                <Label right={`about ${spokenLength(spokenSeconds(s.script))}`}>Script</Label>
                <textarea value={s.script} disabled={busyS} maxLength={1500} rows={8} onChange={(e) => update(s.id, (x) => ({ ...x, script: e.target.value }))} className={`${field} resize-none ${busyS ? "os-shimmer" : ""}`} style={fieldStyle} placeholder="What you say on this slide" aria-label="Script" />
                <div className="mt-2 flex flex-wrap gap-2">
                  <Pill busy={busySlides.includes(s.id)} onClick={() => void rewriteScript(s.id, "")}>
                    Rewrite
                  </Pill>
                  <Pill disabled={busyS || !s.script} onClick={() => void rewriteScript(s.id, "shorter")}>
                    Shorter
                  </Pill>
                  <Pill disabled={busyS || !s.script} onClick={() => void rewriteScript(s.id, "longer")}>
                    Longer
                  </Pill>
                </div>
                <Label right={s.transition}>{i === 0 ? "How the deck opens" : "Transition into this slide"}</Label>
                <div className="grid grid-cols-4 gap-1.5">
                  {SLIDE_TRANSITIONS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={s.transition === t}
                      onClick={() => {
                        update(s.id, (x) => ({ ...x, transition: t }));
                        setPlay((p) => p + 1);
                      }}
                      className="state rounded-[var(--md-shape-s)] py-2 t-label-m transition-colors"
                      style={s.transition === t ? { background: "var(--md-primary)", color: "var(--md-on-primary)" } : { background: "var(--md-surface-container-high)", color: "var(--md-on-surface-variant)" }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          <div className="mt-6 flex items-center justify-between gap-4">
            <span className="t-body-s on-variant">Slides are made on Octopilot. You can close the tab while they are.</span>
            <Primary onClick={make} disabled={!!busy}>
              Make slides
            </Primary>
          </div>
        </section>
      </div>
    );
  } else {
    body = <MakeStep key="make" draft={draft} theme={theme} edit={edit} onOpenDeck={onOpenDeck} onNotice={setNotice} />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" style={{ background: "var(--md-surface-dim)" }}>
      {header}
      {noticeBar}
      {body}
    </div>
  );
}

/** Step 4: OctoSlides makes the deck from the plan; it carries on if the tab closes. */
function MakeStep({
  draft,
  theme,
  edit,
  onOpenDeck,
  onNotice,
}: {
  draft: SlidesDraft;
  theme: Theme;
  edit: (f: (d: SlidesDraft) => SlidesDraft) => void;
  onOpenDeck: (runId: string) => void;
  onNotice: (n: string | null) => void;
}) {
  const shown = useMemo(() => shownSlides(draft), [draft]);
  const [titles, setTitles] = useState(() => shown.map((s) => s.title));
  const [rendered, setRendered] = useState<number[]>([]);
  const [images, setImages] = useState<Record<number, string>>({});
  const [stage, setStage] = useState(0);
  const [phase, setPhase] = useState<"starting" | "making" | "done" | "failed">("starting");
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [presenting, setPresenting] = useState<ArrayBuffer | null>(null);
  const [fileBusy, setFileBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const urls = useRef<string[]>([]);
  const runIdRef = useRef(draft.runId ?? null);
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  });

  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  useEffect(() => {
    const controller = new AbortController();
    let ended = false;
    let pending: { kind?: string; question: string } | null = null;
    const loadImages = async (id: string, slides: number[], version: number) => {
      for (const n of slides) {
        const res = await fetchWithUserAuthorization(`${RUNS}/${id}/files/render/slide-${n}.png?v=${version}`, { signal: controller.signal }).catch(() => null);
        if (!res?.ok) continue;
        const url = URL.createObjectURL(await res.blob());
        urls.current.push(url);
        setImages((m) => ({ ...m, [n]: url }));
      }
    };
    const answer = async (id: string, q: { kind?: string; question: string }) => {
      if (pending !== q || controller.signal.aborted) return;
      const d = draftRef.current;
      const reply = q.kind === "slide_count" ? `${shownSlides(d).length} slides` : q.kind === "color_theme" ? d.theme : null;
      if (!reply) return setQuestion(q.question);
      await fetchWithUserAuthorization(`${RUNS}/${id}/answer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answer: reply }) }).catch(() => undefined);
    };
    const follow = async (id: string) => {
      setPhase("making");
      for (let tries = 0; !controller.signal.aborted && !ended; tries++) {
        try {
          const res = await fetchWithUserAuthorization(`${RUNS}/${id}/events`, { signal: controller.signal, headers: { Accept: "text/event-stream" } });
          if (res.status === 404) {
            ended = true;
            setPhase("failed");
            setError("That deck is no longer available.");
            return;
          }
          if (!res.ok || !res.body) throw new Error("stream");
          tries = 0;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buf = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            let cut: number;
            while ((cut = buf.indexOf("\n\n")) >= 0) {
              const chunk = buf.slice(0, cut);
              buf = buf.slice(cut + 2);
              const line = chunk.split("\n").find((l) => l.startsWith("data: "));
              if (!line) continue;
              const ev = JSON.parse(line.slice(6)) as { type: string; [k: string]: unknown };
              switch (ev.type) {
                case "outline": {
                  const t = (ev.slides as Array<{ title: string }>).map((s) => s.title);
                  if (t.length) setTitles(t);
                  break;
                }
                case "tool_started": {
                  const s = stageOf(String(ev.name));
                  if (s !== undefined) setStage((x) => Math.max(x, s));
                  break;
                }
                case "slides_rendered":
                  setRendered(ev.slides as number[]);
                  setStage((x) => Math.max(x, 3));
                  void loadImages(id, ev.slides as number[], Number(ev.version));
                  break;
                case "deck_ready":
                  setStage(4);
                  break;
                case "ask_user": {
                  const q = { kind: ev.kind as string | undefined, question: String(ev.question) };
                  pending = q;
                  setTimeout(() => void answer(id, q), 400);
                  break;
                }
                case "answered":
                  pending = null;
                  setQuestion(null);
                  break;
                case "complete":
                  pending = null;
                  ended = true;
                  setStage(4);
                  setQuestion(null);
                  setPhase("done");
                  break;
                case "error":
                case "stopped":
                  ended = true;
                  setPhase("failed");
                  setError(String(ev.message || "The designer stopped before the deck was finished."));
                  break;
              }
            }
          }
        } catch {
          if (controller.signal.aborted) return;
        }
        if (ended) return;
        await new Promise((r) => setTimeout(r, Math.min(10_000, 600 * (tries + 1))));
      }
    };
    const begin = async () => {
      let id = runIdRef.current;
      if (!id) {
        try {
          const res = await fetchWithUserAuthorization(RUNS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: deckRequest(draftRef.current) }), signal: controller.signal });
          const data = (await res.json().catch(() => ({}))) as { runId?: string; error?: string };
          if (!res.ok || !data.runId) throw new Error(data.error || "Couldn't start the deck. Try again.");
          id = data.runId;
          runIdRef.current = id;
          edit((d) => ({ ...d, runId: id ?? undefined }));
        } catch (e) {
          if (controller.signal.aborted) return;
          setPhase("failed");
          setError((e as Error).message);
          return;
        }
      }
      await follow(id);
    };
    void begin();
    return () => controller.abort();
  }, [attempt, edit]);

  const retry = () => {
    // the deck never started or stopped: make it again from the plan
    if (error && rendered.length === 0) {
      runIdRef.current = null;
      edit((d) => ({ ...d, runId: undefined }));
    }
    setError(null);
    setPhase("starting");
    setStage(0);
    setRendered([]);
    setAttempt((a) => a + 1);
  };

  const file = async () => {
    const id = runIdRef.current;
    if (!id) throw new Error("The deck is not ready yet.");
    const res = await fetchWithUserAuthorization(`${RUNS}/${id}/files/deck.pptx`);
    if (!res.ok) throw new Error("The deck is not ready yet.");
    return res.arrayBuffer();
  };
  const present = async () => {
    setFileBusy(true);
    try {
      setPresenting(await file());
    } catch (e) {
      onNotice((e as Error).message);
    } finally {
      setFileBusy(false);
    }
  };
  const download = async () => {
    setFileBusy(true);
    try {
      const blob = new Blob([await file()], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${draftTitle(draft).replace(/[\\/:*?"<>|]+/g, " ").trim() || "Deck"}.pptx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      onNotice((e as Error).message);
    } finally {
      setFileBusy(false);
    }
  };

  const n = titles.length;
  const ready = Math.min(rendered.length, n);
  const now = Array.from({ length: n }, (_, i) => i + 1).find((x) => !rendered.includes(x));
  const failed = phase === "failed";
  const scripts = shown.map((s) => s.script);
  const slideAt = (i: number, big = false) =>
    images[i + 1] ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={images[i + 1]} alt={`Slide ${i + 1}: ${titles[i]}`} className={`aspect-[16/9] w-full object-cover ${big ? "rounded-xl" : "rounded-md"}`} />
    ) : (
      <Sketch theme={theme} direction={shown[i]?.direction ?? "Bullets"} index={i} title={big ? titles[i] : undefined} big={big} />
    );

  return (
    <div className="enter grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px]">
      {presenting && <Presenter pptx={presenting} references={images} startSlide={page} onClose={() => setPresenting(null)} />}
      <section className="min-h-0 overflow-y-auto p-6">
        {phase === "done" ? (
          <div className="enter mx-auto max-w-[860px]">
            <div className="flex items-center gap-3">
              <h2 className="t-headline-s flex-1">Your deck is ready</h2>
              <span className="t-label-m rounded-full px-3 py-1" style={{ background: "var(--md-secondary-container)", color: "var(--md-on-secondary-container)" }}>
                In Your decks
              </span>
            </div>
            <p className="t-body-m on-variant mt-1">
              {draftTitle(draft)} · {n} slides · {spokenLength(scripts.reduce((a, s) => a + spokenSeconds(s), 0))}
            </p>
            <div className="mt-5">{slideAt(page, true)}</div>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {titles.map((t, i) => (
                <button key={i} type="button" onClick={() => setPage(i)} aria-label={`Slide ${i + 1}: ${t}`} aria-current={page === i} className="w-[104px] shrink-0 rounded-lg p-[2px] transition-shadow" style={{ boxShadow: page === i ? "0 0 0 2px var(--md-primary)" : "none" }}>
                  {slideAt(i)}
                </button>
              ))}
            </div>
            {scripts[page] && (
              <p key={page} className="enter t-body-m on-variant mt-3 pl-3" style={{ borderLeft: "3px solid var(--md-outline-variant)" }}>
                {scripts[page]}
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" onClick={() => void present()} disabled={fileBusy} className="state btn btn-filled has-icon !h-11 !px-6">
                ▶ Present
              </button>
              <button type="button" onClick={() => runIdRef.current && onOpenDeck(runIdRef.current)} className="state btn btn-tonal !h-11">
                Refine with the designer
              </button>
              <button type="button" onClick={() => void download()} disabled={fileBusy} className="state btn btn-outlined !h-11">
                Download .pptx
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Start a new guided deck? This one stays in Your decks.")) edit(() => EMPTY_DRAFT);
                }}
                className="state btn btn-text !h-11"
              >
                New guided deck
              </button>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-[860px]">
            <div className="flex items-center gap-3">
              <span className={`flex h-11 w-11 items-center justify-center rounded-full ${failed ? "" : "os-glow"}`} style={{ background: failed ? "var(--md-error-container)" : "var(--md-primary)", color: failed ? "var(--md-on-error-container)" : "var(--md-on-primary)" }} aria-hidden="true">
                {failed ? "!" : "▶"}
              </span>
              <div>
                <h2 className="t-title-l">{failed ? "The deck stopped" : "Making your slides"}</h2>
                <p className="t-body-m on-variant">{phase === "starting" ? "Handing your plan to the designer" : `${ready} of ${n} ready`}</p>
              </div>
            </div>
            <div className="progress-linear mt-4 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--md-surface-container-high)" }}>
              <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(3, n ? (ready / n) * 100 : 0)}%`, background: "var(--md-primary)", transitionTimingFunction: "var(--md-ease-emphasized)" }} />
            </div>
            <ol className="mt-5 grid grid-cols-4 gap-3" aria-label="Slides">
              {titles.map((t, i) => {
                const done = rendered.includes(i + 1);
                return (
                  <li key={i} className="relative" aria-label={`Slide ${i + 1}, ${t}, ${done ? "ready" : "in progress"}`}>
                    <div className={`rounded-lg p-[2px] transition-shadow ${done ? "os-pop" : "os-shimmer"}`} style={{ boxShadow: now === i + 1 && !failed ? "0 0 0 2px var(--md-primary)" : "none" }}>
                      {done ? slideAt(i) : <div className="aspect-[16/9] w-full rounded-md" style={{ background: "var(--md-surface-container)" }} />}
                    </div>
                    <span className="t-label-s on-variant absolute left-2 top-1.5">{i + 1}</span>
                    {done && (
                      <span className="os-pop absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full text-[11px]" style={{ background: "var(--md-primary)", color: "var(--md-on-primary)" }}>
                        ✓
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
            {question && (
              <div className="enter mt-5 flex items-center gap-3 rounded-[var(--md-shape-m)] p-4" style={{ background: "var(--md-secondary-container)", color: "var(--md-on-secondary-container)" }}>
                <div className="flex-1">
                  <div className="t-title-s">The designer has a question</div>
                  <div className="t-body-s">{question}</div>
                </div>
                <button type="button" onClick={() => runIdRef.current && onOpenDeck(runIdRef.current)} className="state btn btn-tonal">
                  Answer
                </button>
              </div>
            )}
            {failed && (
              <div className="enter mt-5">
                <p className="t-body-m" style={{ color: "var(--md-error)" }}>
                  {error}
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={retry} className="state btn btn-filled">
                    Try again
                  </button>
                  {runIdRef.current && (
                    <button type="button" onClick={() => onOpenDeck(runIdRef.current!)} className="state btn btn-text">
                      Open with the designer
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
      <aside className="min-h-0 overflow-y-auto p-5" style={{ background: "var(--md-surface)", borderLeft: "1px solid var(--md-outline-variant)" }}>
        <h3 className="t-title-s mb-3">What the designer is doing</h3>
        <ol className="space-y-2.5">
          {STAGES.map((s, i) => {
            const doneStage = i < stage || phase === "done";
            const active = i === stage && phase === "making";
            return (
              <li key={s} className="flex items-center gap-2.5 t-body-m transition-opacity" style={{ opacity: doneStage || active ? 1 : 0.45 }}>
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] ${active ? "os-orbit" : ""}`} style={doneStage ? { background: "var(--md-primary)", color: "var(--md-on-primary)" } : { border: `2px solid ${active ? "var(--md-primary)" : "var(--md-outline)"}`, borderTopColor: active ? "transparent" : undefined }}>
                  {doneStage ? "✓" : ""}
                </span>
                {s}
              </li>
            );
          })}
        </ol>
        <p className="t-body-s on-variant mt-6 rounded-[var(--md-shape-m)] p-3" style={{ background: "var(--md-surface-container-low)" }}>
          You can close the tab. The deck keeps going and waits in Your decks.
        </p>
      </aside>
    </div>
  );
}
