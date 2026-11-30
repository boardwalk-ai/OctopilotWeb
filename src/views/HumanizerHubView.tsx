"use client";

import { useEffect, useRef, useState } from "react";
import { HumanizerService } from "@/services/HumanizerService";
import { CreditService, CreditDeductionError } from "@/services/CreditService";
import { AppHeader, LogoNav, MainHeaderActions } from "@/components/header";
import styles from "./HumanizerHubView.module.css";

// ── Types ─────────────────────────────────────────────────────────────────────

type Params = { educationLevel: string; strength: string; detector: string };

const EDUCATION = ["Middle School", "High School", "Standard", "College"];
const STRENGTH = ["Low", "Medium", "High"];
const DETECTORS = ["GPTZero", "Originality", "Turnitin"];

// ── Utility ───────────────────────────────────────────────────────────────────

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// Never surface the provider's name to users.
function friendlyError(err: unknown): string {
  if (err instanceof CreditDeductionError) return err.message;
  const raw = err instanceof Error ? err.message : "";
  if (!raw || /stealth|api error|internal server/i.test(raw)) {
    return "The humanizer could not process this text. Try again in a moment";
  }
  return raw;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// ── Dust: the draft disintegrates when you press Humanize ────────────────────
// Mirrors the textarea's visible text into word boxes, rasterizes it, and
// blows the grains up and to the right. Resolves when the dust has cleared.

function disintegrate(textarea: HTMLTextAreaElement, host: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    if (prefersReducedMotion() || !textarea.value.trim()) return resolve();

    const cs = getComputedStyle(textarea);
    const tr = textarea.getBoundingClientRect();
    const hr = host.getBoundingClientRect();

    // Mirror element with identical text layout
    const mirror = document.createElement("div");
    const props = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "wordSpacing"] as const;
    props.forEach((p) => { (mirror.style as unknown as Record<string, string>)[p] = cs[p]; });
    Object.assign(mirror.style, {
      position: "fixed", left: `${tr.left}px`, top: `${tr.top}px`, width: `${textarea.clientWidth}px`,
      whiteSpace: "pre-wrap", wordBreak: "break-word", visibility: "hidden", pointerEvents: "none",
    });
    const words: { text: string; el: HTMLSpanElement }[] = [];
    textarea.value.split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) { mirror.appendChild(document.createTextNode(part)); return; }
      const s = document.createElement("span");
      s.textContent = part;
      mirror.appendChild(s);
      words.push({ text: part, el: s });
    });
    document.body.appendChild(mirror);

    const PAD = 240, S = 2;
    const W = hr.width + PAD * 2, H = hr.height + PAD * 2;
    const off = document.createElement("canvas");
    off.width = Math.ceil(W * S); off.height = Math.ceil(H * S);
    const o = off.getContext("2d")!;
    o.scale(S, S);
    o.fillStyle = "#000";
    o.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = o.measureText("Hg");
    const asc = m.fontBoundingBoxAscent || parseFloat(cs.fontSize) * 0.8;
    const desc = m.fontBoundingBoxDescent || parseFloat(cs.fontSize) * 0.2;
    const scrollTop = textarea.scrollTop;
    const visTop = tr.top, visBottom = tr.bottom;

    words.forEach(({ text, el }) => {
      const r = el.getBoundingClientRect();
      const top = r.top - scrollTop;
      if (top + r.height < visTop || top > visBottom) return; // only what the user can see
      const x = r.left - hr.left + PAD;
      const y = top - hr.top + PAD + (r.height - (asc + desc)) / 2 + asc;
      const mw = o.measureText(text).width || r.width;
      o.save(); o.translate(x, y); o.scale(r.width / mw, 1); o.fillText(text, 0, 0); o.restore();
    });
    mirror.remove();

    const img = o.getImageData(0, 0, off.width, off.height).data;
    type P = { x: number; y: number; wx: number; wy: number; delay: number; curl: number };
    const parts: P[] = [];
    const minX = PAD, spanX = hr.width;
    for (let y = 0; y < off.height; y += 2) {
      for (let x = 0; x < off.width; x += 2) {
        if (img[(y * off.width + x) * 4 + 3] > 110) {
          const px = x / S, py = y / S;
          const ang = -0.45 - Math.random() * 0.9;
          const dist = 120 + Math.random() * 260;
          parts.push({
            x: px, y: py,
            wx: Math.cos(ang) * dist + 60, wy: Math.sin(ang) * dist,
            delay: ((px - minX) / spanX) * 0.45 + ((py - PAD) / hr.height) * 0.15 + Math.random() * 0.15,
            curl: (Math.random() - 0.5) * 50,
          });
        }
      }
    }
    if (!parts.length) return resolve();

    const canvas = document.createElement("canvas");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    Object.assign(canvas.style, {
      position: "fixed", left: `${hr.left - PAD}px`, top: `${hr.top - PAD}px`,
      width: `${W}px`, height: `${H}px`, pointerEvents: "none", zIndex: "90",
    });
    document.body.appendChild(canvas);
    const ctx = canvas.getContext("2d")!;
    textarea.classList.add(styles.textareaGone);

    const ink = getComputedStyle(host).getPropertyValue("--hh-text").trim() || "#f2efe9";
    const red = "#ef4444";
    const DUR = 1.0, t0 = performance.now();
    const frame = (now: number) => {
      const t = (now - t0) / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      let alive = 0;
      for (const p of parts) {
        const k = Math.min(1, Math.max(0, (t - p.delay) / DUR));
        if (k >= 1) continue;
        alive++;
        const e = Math.pow(k, 1.6);
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = k > 0.04 ? red : ink;
        const sz = k > 0.04 ? 1.4 : 0.9;
        ctx.fillRect(p.x + p.wx * e + Math.sin(k * 3 + p.delay * 9) * p.curl * k, p.y + p.wy * e, sz, sz);
      }
      if (alive > 0 && t < 2.2) requestAnimationFrame(frame);
      else { canvas.remove(); resolve(); }
    };
    requestAnimationFrame(frame);
  });
}

// ── Segmented pill choice ─────────────────────────────────────────────────────

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <fieldset className={styles.choice}>
      <legend className={styles.choiceLabel}>{label}</legend>
      <div className={styles.pills} role="radiogroup" aria-label={label}>
        {options.map((opt) => (
          <button
            key={opt}
            type="button"
            role="radio"
            aria-checked={value === opt}
            className={`${styles.pill} ${value === opt ? styles.pillOn : ""}`}
            onClick={() => onChange(opt)}
          >
            {opt}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function HumanizerHubView({ onBack }: { onBack: () => void }) {
  const [page, setPage] = useState<1 | 2>(1);
  const [content, setContent] = useState("");
  const [params, setParams] = useState<Params>({ educationLevel: "Standard", strength: "Medium", detector: "GPTZero" });

  const [isProcessing, setIsProcessing] = useState(false);
  const [dusting, setDusting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [result, setResult] = useState("");
  const [displayed, setDisplayed] = useState("");
  const [streaming, setStreaming] = useState(false);
  const streamRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamIndexRef = useRef(0);

  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputCardRef = useRef<HTMLDivElement>(null);

  const inputWords = countWords(content);
  const resultWords = countWords(result);
  const wordDelta = resultWords - inputWords;

  // ── Typewriter ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!result) return;
    setDisplayed("");
    setStreaming(true);
    streamIndexRef.current = 0;
    const CHUNK = 4, BASE_DELAY = 12, JITTER = 8;
    const tick = () => {
      const idx = streamIndexRef.current;
      if (idx >= result.length) { setStreaming(false); return; }
      const next = Math.min(idx + CHUNK, result.length);
      setDisplayed(result.slice(0, next));
      streamIndexRef.current = next;
      streamRef.current = setTimeout(tick, BASE_DELAY + Math.random() * JITTER);
    };
    streamRef.current = setTimeout(tick, 60);
    return () => { if (streamRef.current) clearTimeout(streamRef.current); };
  }, [result]);

  // ── Humanize ───────────────────────────────────────────────────────────────
  const handleHumanize = async () => {
    if (!content.trim() || isProcessing) return;
    const words = countWords(content);
    setIsProcessing(true);
    setError(null);
    setResult("");
    setDisplayed("");

    const request = (async () => {
      await CreditService.ensureSufficientHumanizerCreditsForWords(words);
      const output = await HumanizerService.stealthGPT({
        prompt: content.trim(),
        rephrase: true,
        educationLevel: params.educationLevel,
        strength: params.strength,
        detector: params.detector,
      });
      await CreditService.deductHumanizerCreditsForWords(words, {
        idempotencyKey: CreditService.createDeductionKey(`humanizerhub:${words}`),
      });
      return output;
    })();
    request.catch(() => {}); // handled below, after the dust settles

    // The draft turns to dust while the request runs
    if (textareaRef.current && inputCardRef.current) {
      setDusting(true);
      await disintegrate(textareaRef.current, inputCardRef.current);
      setDusting(false);
    }

    try {
      const output = await request;
      setResult(output);
      setPage(2);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      textareaRef.current?.classList.remove(styles.textareaGone);
      setIsProcessing(false);
    }
  };

  // ── Copy ───────────────────────────────────────────────────────────────────
  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = result;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  // ── Redo ───────────────────────────────────────────────────────────────────
  const handleRedo = () => {
    if (streamRef.current) clearTimeout(streamRef.current);
    setPage(1);
    setResult("");
    setDisplayed("");
    setStreaming(false);
    setError(null);
  };

  const cost = CreditService.estimateCharge(0, inputWords, 0);

  return (
    <div className={styles.shell}>
      <AppHeader left={<LogoNav />} right={<MainHeaderActions />} />
      <div style={{ height: 64, flexShrink: 0 }} aria-hidden />

      {/* Working state, shown once the dust has cleared */}
      {isProcessing && !dusting && (
        <div className={styles.working} role="status" aria-live="polite">
          <div className={styles.workingCard}>
            <p className={styles.workingTitle}>Rewriting {inputWords.toLocaleString()} words</p>
            <p className={styles.workingSub}>Varying sentence rhythm and phrasing so the draft reads like a person wrote it</p>
            <div className={styles.track}><div className={styles.trackFill} /></div>
          </div>
        </div>
      )}

      <div className={`${styles.pageTrack} ${page === 2 ? styles.onPage2 : ""}`}>

        {/* ═════════════ PAGE 1 ═════════════ */}
        <div className={styles.page} aria-hidden={page !== 1} inert={page !== 1}>
          <div className={styles.topNav}>
            <button className={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`} onClick={onBack}>
              <svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6" /></svg>
              Back
            </button>
            <span className={styles.crumb}>Humanizer Hub</span>
          </div>

          <div className={styles.p1Body}>
            <div className={styles.p1Left}>
              <div className={styles.head}>
                <h1 className={styles.title}>Make AI-drafted text read like you wrote it</h1>
                <p className={styles.sub}>Paste a draft, choose how it should sound, and get a natural rewrite you can check against detectors</p>
              </div>

              {error && (
                <div className={styles.errorBar} role="alert">
                  <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 8v4M12 16h.01" /></svg>
                  {error}
                </div>
              )}

              <div className={styles.inputCard} ref={inputCardRef}>
                <div className={styles.cardHead}>
                  <span className={styles.cardLabel}>Your draft</span>
                  <span className={`${styles.meta} ${inputWords > 0 ? styles.metaOn : ""}`}>
                    {inputWords.toLocaleString()} words
                  </span>
                </div>
                <textarea
                  ref={textareaRef}
                  className={styles.textarea}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Paste an essay, article, or any text"
                  disabled={isProcessing}
                />
                <div className={styles.cardFoot}>
                  <button className={styles.textBtn} onClick={() => setContent("")} disabled={!content || isProcessing}>
                    Clear
                  </button>
                  <span className={styles.meta}>{content.length.toLocaleString()} characters</span>
                </div>
              </div>
            </div>

            <div className={styles.p1Right}>
              <Choice label="Reading level" value={params.educationLevel} options={EDUCATION}
                onChange={(v) => setParams((p) => ({ ...p, educationLevel: v }))} />
              <Choice label="Rewrite strength" value={params.strength} options={STRENGTH}
                onChange={(v) => setParams((p) => ({ ...p, strength: v }))} />
              <Choice label="Tuned for" value={params.detector} options={DETECTORS}
                onChange={(v) => setParams((p) => ({ ...p, detector: v }))} />

              <div className={styles.ctaBlock}>
                <button
                  className={`${styles.btn} ${styles.btnPrimary} ${styles.btnLg}`}
                  disabled={!content.trim() || isProcessing}
                  onClick={handleHumanize}
                >
                  Humanize
                  <svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </button>
                <p className={styles.cost}>
                  {inputWords > 0 ? `About ${cost.toLocaleString()} OctoCredits` : "Paste text to see the cost"}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* ═════════════ PAGE 2 ═════════════ */}
        <div className={styles.page} aria-hidden={page !== 2} inert={page !== 2}>
          <div className={styles.topNav}>
            <button className={`${styles.btn} ${styles.btnGhost} ${styles.btnSm}`} onClick={handleRedo}>
              <svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6" /></svg>
              Back
            </button>
            <span className={styles.crumb}>Humanizer Hub</span>
          </div>

          <div className={styles.p2Body}>
            <div className={styles.p2Left}>
              <div className={styles.head}>
                <h2 className={styles.titleSm}>Your rewrite</h2>
                <p className={styles.sub}>
                  {params.educationLevel} reading level · {params.strength.toLowerCase()} strength · tuned for {params.detector}
                </p>
              </div>
              <div className={styles.resultCard}>
                <div className={styles.cardHead}>
                  <span className={styles.cardLabel}>
                    {streaming && <span className={styles.liveDot} />}
                    {streaming ? "Writing" : "Rewritten text"}
                  </span>
                  <span className={styles.meta}>{resultWords.toLocaleString()} words</span>
                </div>
                <div className={styles.resultText}>
                  {displayed}
                  {streaming && <span className={styles.caret} />}
                </div>
              </div>
            </div>

            <div className={styles.p2Right}>
              <dl className={styles.stats}>
                <div><dt>Before</dt><dd>{inputWords.toLocaleString()}</dd></div>
                <div><dt>After</dt><dd>{resultWords.toLocaleString()}</dd></div>
                <div>
                  <dt>Change</dt>
                  <dd className={wordDelta >= 0 ? styles.up : styles.down}>
                    {wordDelta >= 0 ? "+" : ""}{wordDelta.toLocaleString()}
                  </dd>
                </div>
              </dl>

              <button
                className={`${styles.btn} ${copied ? styles.btnDone : styles.btnPrimary} ${styles.btnLg}`}
                onClick={handleCopy}
                disabled={!result || streaming}
              >
                {copied ? (
                  <><svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5" /></svg>Copied</>
                ) : (
                  <><svg viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M4 16V5a1 1 0 0 1 1-1h11" /></svg>Copy text</>
                )}
              </button>

              <div>
                <p className={styles.choiceLabel}>Check it with a detector</p>
                <div className={styles.linkPills}>
                  <a href="https://gptzero.me" target="_blank" rel="noopener noreferrer" className={`${styles.btn} ${styles.btnQuiet} ${styles.btnSm}`}>
                    GPTZero
                    <svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9" /></svg>
                  </a>
                  <a href="https://www.turnitin.com" target="_blank" rel="noopener noreferrer" className={`${styles.btn} ${styles.btnQuiet} ${styles.btnSm}`}>
                    Turnitin
                    <svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9" /></svg>
                  </a>
                </div>
              </div>

              <button className={`${styles.btn} ${styles.btnQuiet} ${styles.btnLg} ${styles.redo}`} onClick={handleRedo}>
                <svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
                Start over
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
