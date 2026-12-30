/** Weekly posting progress. Pure, so it can be tested without a database. */

export const DEFAULT_GOAL = 3;
export const GOAL_KEY = "syntra-weekly-goal";
export const WEEKS = 12;

export interface Activity {
  /** Posts and infographics shared per week, oldest first; the last entry is this week. */
  weeks: number[];
  published: number;
  drafts: number;
  saved: number;
  infographics: number;
}

export function clampGoal(n: unknown): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(14, Math.max(1, v)) : DEFAULT_GOAL;
}

/**
 * Weeks in a row that met the goal. This week counts once it's met; until then the streak
 * runs up to last week, so it doesn't drop to zero on a Monday morning.
 */
export function streak(weeks: number[], goal: number): number {
  let i = weeks.length - 1;
  if (i >= 0 && weeks[i] < goal) i--;
  let n = 0;
  for (; i >= 0 && weeks[i] >= goal; i--) n++;
  return n;
}

/** The line shown after sharing, e.g. "2 of 3 this week". */
export function progressLine(week: number, goal: number, weeksInARow: number): { title: string; detail: string } {
  if (week === goal) {
    return {
      title: "Weekly goal reached",
      detail: weeksInARow > 1 ? `${weeksInARow} weeks in a row. Nice rhythm.` : `${goal} shared this week. Keep it going next week.`,
    };
  }
  if (week > goal) return { title: "Shared", detail: `${week} this week, ${week - goal} past your goal.` };
  const left = goal - week;
  return { title: "Shared", detail: `${week} of ${goal} this week. ${left} more to reach your goal.` };
}
