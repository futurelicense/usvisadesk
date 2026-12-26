import { createHmac, timingSafeEqual } from "node:crypto";
import { billingState, PLAN_AMOUNT_KOBO, type BillingState, type SubscriptionStatus } from "@/lib/billing";
import { sql } from "./db";
import type { WorkspaceContext } from "./workspace";

/**
 * Subscriptions through Paystack. Payments are off until PAYSTACK_SECRET_KEY is set, and
 * while they're off every workspace has full access, so deploying this locks nobody out.
 */

const API = "https://api.paystack.co";

export function billingEnabled(): boolean {
  return Boolean(process.env.PAYSTACK_SECRET_KEY) && process.env.BILLING_ENABLED !== "0";
}

function secret(): string {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new BillingError("Payments aren't set up on this server.");
  return key;
}

export class BillingError extends Error {}

export async function getBilling(workspaceId: string, now = new Date()): Promise<BillingState> {
  const [row] = await sql<{ status: SubscriptionStatus; trialEndsAt: Date; currentPeriodEnd: Date | null }[]>`
    select status, trial_ends_at as "trialEndsAt", current_period_end as "currentPeriodEnd"
      from subscriptions where workspace_id = ${workspaceId}`;
  return billingState(row ?? null, billingEnabled(), now);
}

/** For API routes that make things: a 402 response once the trial is over, or null. */
export async function paywalled(ctx: WorkspaceContext): Promise<Response | null> {
  const billing = await getBilling(ctx.workspace.id);
  if (billing.hasAccess) return null;
  return Response.json(
    { error: "Your free trial has ended. Subscribe to keep creating posts.", code: "payment_required" },
    { status: 402 },
  );
}

async function paystack<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${secret()}`, "Content-Type": "application/json" },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
  if (!res.ok || !data?.status) throw new BillingError(data?.message ?? `The payment service answered HTTP ${res.status}.`);
  return data.data as T;
}

/** Starts a checkout and returns the Paystack page to send the customer to. */
export async function startCheckout(ctx: WorkspaceContext, origin: string): Promise<string> {
  const plan = process.env.PAYSTACK_PLAN_CODE;
  const data = await paystack<{ authorization_url: string }>("/transaction/initialize", {
    method: "POST",
    body: {
      email: ctx.user.email,
      amount: PLAN_AMOUNT_KOBO,
      currency: "NGN",
      // With a plan, Paystack also sets up the monthly renewal.
      ...(plan ? { plan } : {}),
      callback_url: `${origin}/billing/callback`,
      metadata: { workspace_id: ctx.workspace.id, user_id: ctx.user.id },
    },
  });
  return data.authorization_url;
}

interface Charge {
  reference: string;
  status: string;
  amount: number;
  currency: string;
  metadata?: { workspace_id?: string } | string | null;
  customer?: { customer_code?: string; email?: string };
}

function workspaceOf(charge: Charge): string | null {
  const meta = typeof charge.metadata === "string" ? safeJson(charge.metadata) : charge.metadata;
  const id = (meta as { workspace_id?: unknown } | null)?.workspace_id;
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Credits one month for a successful charge, once per reference. Renewals from a Paystack
 * plan carry no metadata, so those are matched to the workspace by the customer code.
 */
export async function applyCharge(charge: Charge, expectedWorkspace?: string): Promise<boolean> {
  if (charge.status !== "success" || charge.currency !== "NGN" || charge.amount < PLAN_AMOUNT_KOBO) return false;
  let workspaceId = workspaceOf(charge);
  const customer = charge.customer?.customer_code ?? null;
  if (!workspaceId && customer) {
    const [row] = await sql<{ workspace_id: string }[]>`select workspace_id from subscriptions where customer_code = ${customer}`;
    workspaceId = row?.workspace_id ?? null;
  }
  if (!workspaceId || (expectedWorkspace && workspaceId !== expectedWorkspace)) return false;
  return sql.begin(async (tx) => {
    const inserted = await tx`
      insert into billing_events (id, workspace_id, kind, amount)
      values (${`charge:${charge.reference}`}, ${workspaceId}, 'charge', ${charge.amount})
      on conflict do nothing returning id`;
    if (!inserted.length) return true; // Already applied.
    await tx`
      insert into subscriptions (workspace_id, status, trial_ends_at, current_period_end, provider, customer_code, updated_at)
      values (${workspaceId}, 'active', now(), now() + interval '1 month', 'paystack', ${customer}, now())
      on conflict (workspace_id) do update set
        status = 'active',
        current_period_end = greatest(coalesce(subscriptions.current_period_end, now()), now()) + interval '1 month',
        provider = 'paystack',
        customer_code = coalesce(excluded.customer_code, subscriptions.customer_code),
        updated_at = now()`;
    return true;
  });
}

/** After the customer returns from checkout. Only credits the signed-in workspace. */
export async function verifyCheckout(ctx: WorkspaceContext, reference: string): Promise<boolean> {
  if (!/^[\w.=-]{1,100}$/.test(reference)) return false;
  const charge = await paystack<Charge>(`/transaction/verify/${encodeURIComponent(reference)}`);
  return applyCharge(charge, ctx.workspace.id);
}

export function validWebhookSignature(rawBody: string, signature: string | null, key = process.env.PAYSTACK_SECRET_KEY): boolean {
  if (!key || !signature) return false;
  const expected = Buffer.from(createHmac("sha512", key).update(rawBody).digest("hex"));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Paystack webhook events. Unknown events are acknowledged and ignored. */
export async function handleWebhook(event: { event?: string; data?: Record<string, unknown> }): Promise<void> {
  const data = event.data ?? {};
  const customer = (data.customer as { customer_code?: string } | undefined)?.customer_code ?? null;
  switch (event.event) {
    case "charge.success":
      await applyCharge(data as unknown as Charge);
      return;
    case "subscription.create":
      if (customer) {
        await sql`
          update subscriptions set subscription_code = ${String(data.subscription_code ?? "") || null},
                 email_token = ${String(data.email_token ?? "") || null}, updated_at = now()
           where customer_code = ${customer}`;
      }
      return;
    case "subscription.not_renew":
    case "subscription.disable":
      // Access continues until the paid month runs out.
      if (customer) await sql`update subscriptions set status = 'canceled', updated_at = now() where customer_code = ${customer}`;
      return;
    case "invoice.payment_failed":
      if (customer) await sql`update subscriptions set status = 'past_due', updated_at = now() where customer_code = ${customer}`;
      return;
  }
}

/** Stops renewal. The current month stays paid. */
export async function cancelSubscription(ctx: WorkspaceContext): Promise<void> {
  const [row] = await sql<{ subscription_code: string | null; email_token: string | null }[]>`
    select subscription_code, email_token from subscriptions where workspace_id = ${ctx.workspace.id}`;
  if (row?.subscription_code && row.email_token) {
    await paystack("/subscription/disable", { method: "POST", body: { code: row.subscription_code, token: row.email_token } });
  }
  await sql`update subscriptions set status = 'canceled', updated_at = now() where workspace_id = ${ctx.workspace.id}`;
}
