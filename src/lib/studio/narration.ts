/**
 * Narrated reels: the script a voice reads over the reel, built from the post's own words so it
 * adds nothing the editor hasn't checked. Pure, so it can be tested without a browser.
 */

export interface Narration {
  /** Read over the opening scene. */
  hook: string;
  /** Read over the key-figure scene. */
  figure: string;
  /** Read over the details scene. */
  details: string;
  /** Read over the closing scene. */
  outro: string;
}

export type NarrationPart = keyof Narration;
export const NARRATION_PARTS: { id: NarrationPart; label: string; scene: "hook" | "stat" | "details" | "outro" }[] = [
  { id: "hook", label: "Opening", scene: "hook" },
  { id: "figure", label: "Key figure", scene: "stat" },
  { id: "details", label: "Details", scene: "details" },
  { id: "outro", label: "Closing", scene: "outro" },
];

export const MAX_PART_CHARS = 500;
export const MAX_NARRATION_CHARS = 1400;

export interface Voice {
  id: string;
  label: string;
  accent: string;
}

/** Azure neural voices. Nigerian English first, since most customers are in Nigeria. */
export const VOICES: Voice[] = [
  { id: "en-NG-EzinneNeural", label: "Ezinne", accent: "Nigerian English · female" },
  { id: "en-NG-AbeoNeural", label: "Abeo", accent: "Nigerian English · male" },
  { id: "en-US-JennyNeural", label: "Jenny", accent: "American English · female" },
  { id: "en-US-GuyNeural", label: "Guy", accent: "American English · male" },
  { id: "en-GB-SoniaNeural", label: "Sonia", accent: "British English · female" },
  { id: "en-GB-RyanNeural", label: "Ryan", accent: "British English · male" },
];
export const DEFAULT_VOICE = VOICES[0].id;
export const isVoice = (v: unknown): v is string => typeof v === "string" && VOICES.some((x) => x.id === v);

export type MusicMood = "none" | "calm" | "upbeat" | "news";
export const MUSIC_MOODS: { id: MusicMood; label: string }[] = [
  { id: "none", label: "No music" },
  { id: "calm", label: "Calm" },
  { id: "upbeat", label: "Upbeat" },
  { id: "news", label: "News" },
];

export const EMPTY_NARRATION: Narration = { hook: "", figure: "", details: "", outro: "" };

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const sentence = (s: string) => {
  const t = clean(s);
  return !t ? "" : /[.!?…]$/.test(t) ? t : `${t}.`;
};

/** A first script from the post itself: the headline, the figure, the details and the source. */
export function defaultNarration(post: { headline: string; stat: string; badge: string; body: string }, brand: string, source: string): Narration {
  const figure = clean(post.stat);
  const label = clean(post.badge);
  return {
    hook: sentence(post.headline),
    figure: figure ? sentence(label ? `${label}: ${figure}` : `The key figure: ${figure}`) : "",
    details: clean(post.body),
    outro: [source ? sentence(source.replace(/^Source:\s*/i, "Source: ").replace(/ · /g, ", ")) : "", brand ? `Follow ${clean(brand)} for more updates.` : "Follow for more updates."]
      .filter(Boolean)
      .join(" "),
  };
}

export function normalizeNarration(v: unknown): Narration | undefined {
  if (!v || typeof v !== "object") return undefined;
  const n = v as Record<string, unknown>;
  const part = (k: NarrationPart) => (typeof n[k] === "string" ? (n[k] as string).slice(0, MAX_PART_CHARS) : "");
  return { hook: part("hook"), figure: part("figure"), details: part("details"), outro: part("outro") };
}

export const narrationChars = (n: Narration) => NARRATION_PARTS.reduce((sum, p) => sum + clean(n[p.id]).length, 0);

/**
 * Sentences, so each can be voiced on its own and timed. Keeps abbreviations like "U.S." and
 * figures like "$4.2" together.
 */
export function splitSentences(text: string): string[] {
  const t = clean(text);
  if (!t) return [];
  return t
    .split(/(?<=[a-z0-9%)”"][.!?])\s+(?=[A-Z0-9“"($₦£€])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface WordCue {
  word: string;
  start: number;
  end: number;
  /** Which sentence the word is in; captions never run across sentences. */
  group: number;
}

/**
 * When each word is spoken, spread across a clip by word length. Speech services return a
 * clip per sentence; this is close enough for captions that follow the voice.
 */
export function wordCues(text: string, start: number, duration: number, group = 0): WordCue[] {
  const words = clean(text).split(" ").filter(Boolean);
  if (!words.length || duration <= 0) return [];
  // A little silence sits at each end of a spoken clip.
  const lead = Math.min(0.12, duration * 0.05);
  const span = Math.max(0.01, duration - lead * 2);
  const weights = words.map((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length + 2);
  const total = weights.reduce((a, b) => a + b, 0);
  let t = start + lead;
  return words.map((word, i) => {
    const d = (weights[i] / total) * span;
    const cue = { word, start: round(t), end: round(t + d), group };
    t += d;
    return cue;
  });
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** The few words around the one being spoken, for the on-screen caption. Stays within one sentence. */
export function captionWindow(cues: WordCue[], t: number, size = 4): { words: WordCue[]; active: number } | null {
  let i = cues.findIndex((c) => t >= c.start && t < c.end);
  let active = true;
  if (i === -1) {
    // Between words: keep the last caption up briefly so it doesn't flicker.
    const prev = cues.findLastIndex((c) => c.end <= t);
    if (prev === -1 || t - cues[prev].end > 0.35) return null;
    i = prev;
    active = false;
  }
  const group = cues[i].group;
  const first = cues.findIndex((c) => c.group === group);
  const inGroup = cues.filter((c) => c.group === group);
  const pos = i - first;
  const from = Math.floor(pos / size) * size;
  return { words: inGroup.slice(from, from + size), active: active ? pos - from : -1 };
}

const XML: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

/** The speech request for one sentence. Text is escaped, so it can't change the request. */
export function buildSsml(text: string, voice: string, rate = 0): string {
  if (!isVoice(voice)) throw new Error("unknown voice");
  const lang = voice.slice(0, 5);
  const escaped = clean(text).replace(/[&<>"']/g, (c) => XML[c]);
  const pct = `${rate >= 0 ? "+" : ""}${Math.round(rate)}%`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${voice}"><prosody rate="${pct}">${escaped}</prosody></voice></speak>`;
}
