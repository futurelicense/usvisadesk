/** Plan details shared by the server and the pages. Amounts are in kobo (₦1 = 100 kobo). */
export const TRIAL_DAYS = 14;
export const PLAN_AMOUNT_KOBO = 350_000;
export const PLAN_LABEL = "₦3,500 / month";

export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled";

export interface BillingState {
  status: SubscriptionStatus;
  trialEndsAt: string;
  currentPeriodEnd: string | null;
  /** False once the trial is over without a paid month running. */
  hasAccess: boolean;
  daysLeft: number;
  /** Whether payments are switched on for this deployment. Off means everyone has access. */
  enabled: boolean;
}

/** Access rules, kept pure so they can be tested without a database. */
export function billingState(
  row: { status: SubscriptionStatus; trialEndsAt: Date; currentPeriodEnd: Date | null } | null,
  enabled: boolean,
  now = new Date(),
): BillingState {
  const trialEndsAt = row?.trialEndsAt ?? new Date(now.getTime() + TRIAL_DAYS * 86_400_000);
  const periodEnd = row?.currentPeriodEnd ?? null;
  const status = row?.status ?? "trialing";
  const paid = periodEnd !== null && periodEnd > now && status !== "trialing";
  const inTrial = trialEndsAt > now;
  const end = paid ? periodEnd! : trialEndsAt;
  return {
    status,
    trialEndsAt: trialEndsAt.toISOString(),
    currentPeriodEnd: periodEnd?.toISOString() ?? null,
    hasAccess: !enabled || paid || inTrial,
    daysLeft: Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86_400_000)),
    enabled,
  };
}
