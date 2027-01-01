/** Shared scheduling rules, used by the server, the API and the planner UI. */

export const CHANNELS = [
  { id: "instagram", label: "Instagram" },
  { id: "tiktok", label: "TikTok" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "facebook", label: "Facebook" },
  { id: "x", label: "X" },
  { id: "youtube", label: "YouTube" },
] as const;
export type Channel = (typeof CHANNELS)[number]["id"] | "";

export const channelLabel = (id: string) => CHANNELS.find((c) => c.id === id)?.label ?? "";
export const normalizeChannel = (v: unknown): Channel => (CHANNELS.some((c) => c.id === v) ? (v as Channel) : "");

export const MAX_NOTE = 280;
/** Open plans per workspace, so a runaway script can't fill the table. */
export const MAX_OPEN_PLANS = 200;
/** A plan may be set slightly in the past (clock drift, a slow form) but not earlier. */
export const PAST_GRACE_MS = 5 * 60_000;
export const MAX_AHEAD_MS = 366 * 86_400_000;

export type PlanKind = "draft" | "infographic";

export interface Plan {
  id: string;
  kind: PlanKind;
  itemId: string;
  title: string;
  dueAt: string;
  channel: Channel;
  note: string;
  remindedAt: string | null;
  doneAt: string | null;
}

/** Checks a requested time. Returns an error message, or null when it's fine. */
export function checkDueAt(dueAt: Date, now: Date): string | null {
  if (Number.isNaN(dueAt.getTime())) return "Pick a date and time.";
  if (dueAt.getTime() < now.getTime() - PAST_GRACE_MS) return "That time has already passed.";
  if (dueAt.getTime() > now.getTime() + MAX_AHEAD_MS) return "Plan at most a year ahead.";
  return null;
}

/** Quick picks shown above the date field, in the person's own time zone. */
export function quickTimes(now: Date): { label: string; at: Date }[] {
  const at = (days: number, hour: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const inAnHour = new Date(now.getTime() + 60 * 60_000);
  inAnHour.setMinutes(inAnHour.getMinutes() < 30 ? 30 : 60, 0, 0);
  const picks: { label: string; at: Date }[] = [{ label: "In an hour", at: inAnHour }];
  const tonight = at(0, 19);
  if (tonight.getTime() - now.getTime() > 90 * 60_000) picks.push({ label: "Tonight, 7 PM", at: tonight });
  picks.push({ label: "Tomorrow, 9 AM", at: at(1, 9) });
  const toMonday = ((8 - now.getDay()) % 7) || 7;
  picks.push({ label: "Monday, 9 AM", at: at(toMonday, 9) });
  return picks;
}

/** Value for <input type="datetime-local"> in the browser's time zone. */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export type PlanGroup = "due" | "today" | "tomorrow" | "week" | "later";
export const GROUP_LABEL: Record<PlanGroup, string> = {
  due: "Due now",
  today: "Later today",
  tomorrow: "Tomorrow",
  week: "This week",
  later: "Later",
};

/** Sorts a plan into the planner's sections, by the viewer's local days. */
export function groupOf(dueAt: Date, now: Date): PlanGroup {
  if (dueAt.getTime() <= now.getTime()) return "due";
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(dueAt) - day(now)) / 86_400_000);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff < 7) return "week";
  return "later";
}

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Folds lines at 75 octets, as the calendar format asks. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curLen = 0;
  for (const ch of line) {
    const len = new TextEncoder().encode(ch).length;
    if (curLen + len > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      curLen = 0;
    }
    cur += ch;
    curLen += len;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** A calendar event with an alarm at the planned time, for phones without push reminders. */
export function buildIcs(plan: Pick<Plan, "id" | "title" | "dueAt" | "channel" | "note">, url: string, now = new Date()): string {
  const start = new Date(plan.dueAt);
  const end = new Date(start.getTime() + 15 * 60_000);
  const where = channelLabel(plan.channel);
  const summary = `Post${where ? ` on ${where}` : ""}: ${plan.title || "Untitled"}`;
  const description = [plan.note, `Open it in Syntra: ${url}`].filter(Boolean).join("\n\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Syntra//Planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${plan.id}@syntra`,
    `DTSTAMP:${icsTime(now)}`,
    `DTSTART:${icsTime(start)}`,
    `DTEND:${icsTime(end)}`,
    `SUMMARY:${icsText(summary)}`,
    `DESCRIPTION:${icsText(description)}`,
    `URL:${icsText(url)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(summary)}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}

/** Where a plan's "Post now" goes: the editor, opened on its share step. */
export const postUrl = (plan: Pick<Plan, "kind" | "itemId" | "id">) =>
  plan.kind === "draft" ? `/studio?draft=${plan.itemId}&post=${plan.id}` : `/infographic?id=${plan.itemId}&post=${plan.id}`;
