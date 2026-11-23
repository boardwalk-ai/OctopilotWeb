/**
 * Guided slides: a deck planned slide by slide, with a script and a
 * transition for each, before OctoSlides designs it. Shared by the page and
 * the API routes; the same steps and wording as the Octopilot app.
 */

export const SLIDE_DIRECTIONS = ["Title", "Bullets", "Big number", "Image + text", "Timeline", "Compare", "Chart", "Quote"] as const;
export const SLIDE_TRANSITIONS = ["Fade", "Push", "Wipe", "Cover", "Zoom", "Dissolve", "Morph", "None"] as const;
export const SCRIPT_TONES = ["Friendly", "Formal", "Energetic"] as const;
export const MAX_SLIDES = 20;
/** The deck request OctoSlides takes is up to 20,000 characters. */
export const MAX_REQUEST = 19_500;

export type GuidedStep = "start" | "plan" | "scripts" | "make";
export type DeckMode = "full" | "slideBySlide";

export type GuidedSlide = {
  id: string;
  title: string;
  content: string;
  direction: string;
  hidden?: boolean;
  script: string;
  transition: string;
};

export type SlidesDraft = {
  v: 1;
  prompt: string;
  mode: DeckMode;
  count: number;
  theme: string;
  tone: string;
  slides: GuidedSlide[];
  step: GuidedStep;
  /** The OctoSlides deck being made (or made) from this plan. */
  runId?: string;
};

export const EMPTY_DRAFT: SlidesDraft = { v: 1, prompt: "", mode: "full", count: 8, theme: "Midnight Citrus", tone: "Friendly", slides: [], step: "start" };

let made = 0;
export const slideId = () => `${Date.now().toString(36)}-${(made++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const shownSlides = (d: SlidesDraft) => d.slides.filter((s) => !s.hidden);

/** The deck's title: the request's first line (OctoSlides titles decks the same way). */
export function draftTitle(d: SlidesDraft) {
  const first = d.prompt.split("\n").map((l) => l.trim()).find(Boolean) ?? "New deck";
  return first.length > 60 ? `${first.slice(0, 60).trimEnd()}…` : first;
}

/** Spoken seconds for a script, at an easy talking pace. */
export function spokenSeconds(script: string) {
  const words = script.trim() ? script.trim().split(/\s+/).length : 0;
  return words ? Math.min(600, Math.max(5, Math.round(words / 2.4))) : 0;
}

export function spokenLength(seconds: number) {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}

export const plannedLength = (n: number) => (n <= 1 ? "about a minute" : `about ${n} minutes`);

/**
 * The request OctoSlides builds the deck from: the approved plan slide by
 * slide, the count and theme stated so the designer doesn't ask, the scripts
 * as speaker notes and the transitions for motion.json.
 */
export function deckRequest(d: SlidesDraft) {
  const slides = shownSlides(d);
  const lines = [
    draftTitle(d),
    "",
    d.prompt.trim(),
    "",
    `Make exactly ${slides.length} slides in the "${d.theme}" theme.`,
    "I have already planned and approved every slide below. Do not ask me about the slide count or the theme. Keep the slides, their order and their titles exactly as planned (call outline_deck with these titles); design each one in the layout I asked for.",
    "Put each slide's script in its speaker notes word for word (slide.addNotes), with any photo credits or sources after it.",
    'Write motion.json with the transition I chose for each slide (the first slide\'s is how the deck opens). For Morph, give the elements that carry over between the two slides the same objectName starting with "!!". None means no transition.',
  ];
  slides.forEach((s, i) => {
    lines.push("", `Slide ${i + 1}: ${s.title.trim()}`, `Layout: ${s.direction}`, `Content: ${s.content.trim()}`, `Transition: ${s.transition}`);
    if (s.script.trim()) lines.push(`Script: ${s.script.trim()}`);
  });
  return lines.join("\n").trim();
}
