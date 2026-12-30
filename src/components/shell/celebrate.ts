"use client";

import { clampGoal, DEFAULT_GOAL, GOAL_KEY, progressLine, streak, type Activity } from "@/lib/activity";

export function readGoal(): number {
  try {
    return clampGoal(window.localStorage.getItem(GOAL_KEY) ?? DEFAULT_GOAL);
  } catch {
    return DEFAULT_GOAL;
  }
}

const COLORS = ["#2563eb", "#0ea5e9", "#19b394", "#f59e0b", "#8b5cf6", "#f4675c"];

function confetti() {
  const canvas = document.createElement("canvas");
  canvas.className = "s-confetti";
  canvas.width = window.innerWidth * devicePixelRatio;
  canvas.height = window.innerHeight * devicePixelRatio;
  document.body.appendChild(canvas);
  const g = canvas.getContext("2d");
  if (!g) return canvas.remove();
  g.scale(devicePixelRatio, devicePixelRatio);
  const w = window.innerWidth;
  const h = window.innerHeight;
  const pieces = Array.from({ length: 90 }, (_, i) => ({
    x: w / 2 + (Math.random() - 0.5) * 60,
    y: h * 0.72,
    vx: (Math.random() - 0.5) * 9,
    vy: -(7 + Math.random() * 9),
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.4,
    s: 5 + Math.random() * 6,
    c: COLORS[i % COLORS.length],
  }));
  const start = performance.now();
  const frame = (t: number) => {
    const age = t - start;
    g.clearRect(0, 0, w, h);
    g.globalAlpha = Math.max(0, 1 - age / 1600);
    for (const p of pieces) {
      p.vy += 0.32;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.r);
      g.fillStyle = p.c;
      g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      g.restore();
    }
    if (age < 1600) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

function ring(value: number, goal: number): string {
  const r = 15;
  const c = 2 * Math.PI * r;
  const done = Math.min(1, value / goal);
  return `<svg viewBox="0 0 36 36" width="40" height="40" aria-hidden="true"><circle cx="18" cy="18" r="${r}" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="4"/><circle cx="18" cy="18" r="${r}" fill="none" stroke="#5eead4" stroke-width="4" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - done)}" transform="rotate(-90 18 18)"/><text x="18" y="22.5" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">${value}</text></svg>`;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** A quiet message at the bottom of the screen, e.g. "Saved". */
export function toast(title: string, detail = "", graphic = "") {
  document.querySelector(".s-toast")?.remove();
  clearTimeout(toastTimer);
  const el = document.createElement("div");
  el.className = "s-toast";
  el.setAttribute("role", "status");
  const text = document.createElement("div");
  const strong = document.createElement("strong");
  strong.textContent = title;
  text.appendChild(strong);
  if (detail) {
    const small = document.createElement("span");
    small.textContent = detail;
    text.appendChild(small);
  }
  if (graphic) el.insertAdjacentHTML("afterbegin", graphic);
  el.appendChild(text);
  document.body.appendChild(el);
  toastTimer = setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 300);
  }, 3600);
}

export function buzz(pattern: number | number[] = 12) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* Not supported. */
  }
}

/** After a first share: progress toward the weekly goal, with confetti when it's reached. */
export function celebrate(activity: Activity | undefined) {
  if (!activity) return;
  const goal = readGoal();
  const week = activity.weeks.at(-1) ?? 0;
  const line = progressLine(week, goal, streak(activity.weeks, goal));
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!calm && (week === goal || week === 1)) confetti();
  buzz(week === goal ? [14, 60, 22] : 14);
  toast(line.title, line.detail, ring(week, goal));
}

/** Reads a publish response and celebrates when it was the first share. */
export async function celebrateResponse(res: Response | null) {
  if (!res?.ok) return;
  const data = (await res.json().catch(() => null)) as { first?: boolean; activity?: Activity } | null;
  if (data?.first) celebrate(data.activity);
}
