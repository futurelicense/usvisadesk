"use client";

import { NARRATION_PARTS, splitSentences, wordCues, type MusicMood, type Narration, type WordCue } from "@/lib/studio/narration";
import { planTimedScenes, type Scene, type SceneKind } from "@/lib/studio/reel";

export const SAMPLE_RATE = 48_000;

/** A reel's sound and timing: scenes follow the voice, captions follow the words. */
export interface ReelTiming {
  length: number;
  scenes: Scene[];
  cues: WordCue[];
  /** Voice and music mixed together, ready to play or encode. */
  audio: AudioBuffer | null;
}

interface Line {
  text: string;
  scene: SceneKind;
}

let decoder: AudioContext | null = null;
const decodeContext = () => (decoder ??= new AudioContext({ sampleRate: SAMPLE_RATE }));

/** Where each part is read, given the scenes the post has. A part without its scene joins the next one. */
function narrationLines(narration: Narration, kinds: SceneKind[]): Line[] {
  const lines: Line[] = [];
  for (const part of NARRATION_PARTS) {
    const at = kinds.indexOf(part.scene);
    const scene = at !== -1 ? part.scene : (kinds.find((k) => k === "details" || k === "outro") ?? "outro");
    for (const text of splitSentences(narration[part.id])) lines.push({ text, scene });
  }
  return lines;
}

export class VoiceRequestError extends Error {}

/** Voice for every sentence, from the server (which caches them). */
export async function fetchVoice(narration: Narration, voice: string, kinds: SceneKind[]): Promise<{ line: Line; buffer: AudioBuffer }[]> {
  const lines = narrationLines(narration, kinds);
  if (!lines.length) throw new VoiceRequestError("Write something for the voice to read first.");
  const res = await fetch("/api/studio/voice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voice, lines: lines.map((l) => l.text) }),
  });
  const data = (await res.json().catch(() => null)) as { ok?: boolean; clips?: string[]; error?: string } | null;
  if (!res.ok || !data?.ok || !data.clips) throw new VoiceRequestError(data?.error ?? "The voice couldn't be made. Try again.");
  const ctx = decodeContext();
  const buffers = await Promise.all(
    data.clips.map((b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return ctx.decodeAudioData(bytes.buffer);
    }),
  );
  return lines.map((line, i) => ({ line, buffer: buffers[i] }));
}

const GAP = 0.18;

/** Scenes, word cues and clip start times from the voice clips. */
export function timeVoice(content: { stat: string; body: string }, clips: { line: Line; buffer: AudioBuffer }[]) {
  const spoken: Partial<Record<SceneKind, number>> = {};
  for (const c of clips) spoken[c.line.scene] = (spoken[c.line.scene] ?? 0) + c.buffer.duration + GAP;
  const scenes = planTimedScenes(content, spoken);
  const placed: { buffer: AudioBuffer; start: number }[] = [];
  const cues: WordCue[] = [];
  const cursor = new Map(scenes.map((s) => [s.kind, s.start + 0.2]));
  for (const [n, c] of clips.entries()) {
    const start = cursor.get(c.line.scene) ?? 0;
    placed.push({ buffer: c.buffer, start });
    cues.push(...wordCues(c.line.text, start, c.buffer.duration, n));
    cursor.set(c.line.scene, start + c.buffer.duration + GAP);
  }
  return { scenes, placed, cues, length: scenes.at(-1)?.end ?? 0 };
}

// Music ------------------------------------------------------------------------

const NOTE = (n: number) => 440 * 2 ** ((n - 69) / 12);

const MOODS: Record<Exclude<MusicMood, "none">, { bpm: number; chords: number[][]; beat: boolean; arp: "slow" | "eighths" | "sixteenths" }> = {
  // MIDI note numbers: Cmaj7, Am7, Fmaj7, G6
  calm: { bpm: 72, chords: [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 55, 59]], beat: false, arp: "slow" },
  // C, G, Am, F
  upbeat: { bpm: 112, chords: [[48, 55, 60, 64], [43, 50, 55, 59], [45, 52, 57, 60], [41, 48, 53, 57]], beat: true, arp: "eighths" },
  // Am, F, C, G
  news: { bpm: 96, chords: [[45, 52, 57, 60], [41, 48, 53, 57], [48, 55, 60, 64], [43, 50, 55, 59]], beat: true, arp: "sixteenths" },
};

/**
 * Original background music, generated from chords and rhythm, so there are no rights to
 * clear. The same mood and length always sound the same.
 */
export async function renderMusic(mood: MusicMood, length: number): Promise<AudioBuffer | null> {
  if (mood === "none" || length <= 0) return null;
  const m = MOODS[mood];
  const ctx = new OfflineAudioContext(2, Math.ceil(length * SAMPLE_RATE), SAMPLE_RATE);
  const master = ctx.createGain();
  master.gain.setValueAtTime(0, 0);
  master.gain.linearRampToValueAtTime(0.9, 0.8);
  master.gain.setValueAtTime(0.9, Math.max(0.9, length - 1.6));
  master.gain.linearRampToValueAtTime(0, length);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = mood === "calm" ? 1400 : 2600;
  filter.connect(master);
  master.connect(ctx.destination);

  const beat = 60 / m.bpm;
  const bar = beat * 4;
  const bars = Math.ceil(length / bar);

  const tone = (freq: number, at: number, dur: number, gain: number, type: OscillatorType, attack = 0.02) => {
    if (at >= length) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(filter);
    osc.start(at);
    osc.stop(Math.min(length, at + dur + 0.05));
  };

  let noise: AudioBuffer | null = null;
  if (m.beat) {
    noise = ctx.createBuffer(1, SAMPLE_RATE * 0.1, SAMPLE_RATE);
    const data = noise.getChannelData(0);
    // A fixed pattern instead of Math.random, so renders are identical.
    for (let i = 0; i < data.length; i++) data[i] = Math.sin(i * 12.9898) * 43758.5453 % 1;
  }

  for (let b = 0; b < bars; b++) {
    const at = b * bar;
    const chord = m.chords[b % m.chords.length];
    // A soft pad holds each chord.
    for (const n of chord) {
      tone(NOTE(n + 12), at, bar * 1.05, 0.05, "sine", 0.6);
      tone(NOTE(n + 12) * 1.004, at, bar * 1.05, 0.025, "triangle", 0.6);
    }
    tone(NOTE(chord[0]), at, bar, 0.09, "sine", 0.05);
    // A simple pattern over the chord.
    const steps = m.arp === "slow" ? 4 : m.arp === "eighths" ? 8 : 16;
    for (let s = 0; s < steps; s++) {
      const note = chord[(s * (m.arp === "slow" ? 1 : 3)) % chord.length] + 24;
      tone(NOTE(note), at + (s * bar) / steps, m.arp === "slow" ? beat * 1.5 : (bar / steps) * 0.9, m.arp === "slow" ? 0.035 : 0.025, "triangle");
    }
    if (m.beat && noise) {
      for (let k = 0; k < 4; k++) {
        const t = at + k * beat;
        if (t >= length) break;
        // Kick: a quick pitch drop.
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.setValueAtTime(120, t);
        osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
        g.gain.setValueAtTime(mood === "news" ? 0.18 : 0.28, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        osc.connect(g).connect(master);
        osc.start(t);
        osc.stop(t + 0.25);
        // Hat on the off-beat.
        const h = t + beat / 2;
        if (h < length) {
          const src = ctx.createBufferSource();
          src.buffer = noise;
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.value = 7000;
          const hg = ctx.createGain();
          hg.gain.setValueAtTime(0.05, h);
          hg.gain.exponentialRampToValueAtTime(0.0001, h + 0.05);
          src.connect(hp).connect(hg).connect(master);
          src.start(h);
        }
      }
    }
  }
  return ctx.startRendering();
}

/** Voice clips over the music, with the music kept low while the voice speaks. */
export async function mixReelAudio(length: number, placed: { buffer: AudioBuffer; start: number }[], music: AudioBuffer | null): Promise<AudioBuffer | null> {
  if (!placed.length && !music) return null;
  const ctx = new OfflineAudioContext(2, Math.ceil(length * SAMPLE_RATE), SAMPLE_RATE);
  if (music) {
    const src = ctx.createBufferSource();
    src.buffer = music;
    const g = ctx.createGain();
    g.gain.value = placed.length ? 0.32 : 0.8;
    src.connect(g).connect(ctx.destination);
    src.start(0);
  }
  for (const p of placed) {
    const src = ctx.createBufferSource();
    src.buffer = p.buffer;
    const g = ctx.createGain();
    g.gain.value = 1;
    src.connect(g).connect(ctx.destination);
    src.start(p.start);
  }
  return normalize(await ctx.startRendering());
}

/** Raises the level so the loudest moment sits just under full scale; reels play next to loud content. */
export function normalize(buffer: AudioBuffer, target = 0.89, maxGain = 6): AudioBuffer {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
    }
  }
  if (peak <= 0) return buffer;
  const gain = Math.min(maxGain, target / peak);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) data[i] *= gain;
  }
  return buffer;
}
