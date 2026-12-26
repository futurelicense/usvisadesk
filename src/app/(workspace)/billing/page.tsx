import type { Metadata } from "next";
import { Icon } from "@/components/shell/icons";
import { PLAN_LABEL, TRIAL_DAYS } from "@/lib/billing";
import { getBilling } from "@/server/billing";
import { requireWorkspace } from "@/server/workspace";
import "./billing.css";

export const metadata: Metadata = { title: "Plan and billing" };
export const dynamic = "force-dynamic";

const FEATURES = [
  "Every industry lane and source",
  "Posts, branded graphics and infographics",
  "AI drafts from the source",
  "Share to WhatsApp, LinkedIn, X and Facebook",
  "Your logo, colors and disclaimer on every post",
];

const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ paid?: string; error?: string; canceled?: string }> }) {
  const { paid, error, canceled } = await searchParams;
  const { workspace } = await requireWorkspace("/billing");
  const billing = await getBilling(workspace.id);
  const owner = workspace.role === "owner";
  const active = billing.status === "active" && billing.hasAccess;
  const endingPaid = billing.status === "canceled" && billing.hasAccess && billing.currentPeriodEnd;

  const status = !billing.enabled
    ? { tone: "info", title: "Every feature is unlocked", text: "Payments aren't switched on for this deployment yet, so there's nothing to pay." }
    : active
      ? { tone: "ok", title: "You're subscribed", text: `${PLAN_LABEL}. Your next payment is due ${billing.currentPeriodEnd ? longDate(billing.currentPeriodEnd) : "next month"}.` }
      : endingPaid
        ? { tone: "info", title: "Subscription cancelled", text: `You keep every feature until ${longDate(billing.currentPeriodEnd!)}. Subscribe again any time.` }
        : billing.status === "past_due"
          ? { tone: "warn", title: "Your last payment didn't go through", text: "Pay now to keep making posts and infographics." }
          : billing.hasAccess
            ? {
                tone: "info",
                title: `Free trial · ${billing.daysLeft} day${billing.daysLeft === 1 ? "" : "s"} left`,
                text: `Every feature is unlocked until ${longDate(billing.trialEndsAt)}. Subscribe any time to keep going after that.`,
              }
            : {
                tone: "warn",
                title: "Your free trial has ended",
                text: "Your drafts, infographics and settings are safe. Subscribe to keep making and sharing posts.",
              };

  return (
    <div className="billing">
      <header className="page-head">
        <p className="s-eyebrow">Plan and billing</p>
        <h1>One plan. Everything included.</h1>
      </header>

      {paid ? (
        <p className="s-success" role="status">
          Payment received. Thank you, your subscription is active.
        </p>
      ) : null}
      {canceled ? (
        <p className="s-success" role="status">
          Your subscription is cancelled. Nothing more will be charged.
        </p>
      ) : null}
      {error ? (
        <p className="s-error" role="alert">
          {error.slice(0, 300)}
        </p>
      ) : null}

      <section className={`billing-status ${status.tone}`}>
        <Icon name={status.tone === "warn" ? "pause" : "check"} />
        <div>
          <h2>{status.title}</h2>
          <p>{status.text}</p>
        </div>
      </section>

      <section className="billing-plan">
        <div>
          <p className="billing-price">
            ₦3,500 <span>/ month</span>
          </p>
          <p className="muted">{TRIAL_DAYS} days free for new workspaces, then billed monthly in naira through Paystack. Cancel any time.</p>
          <ul>
            {FEATURES.map((f) => (
              <li key={f}>
                <Icon name="check" size={18} /> {f}
              </li>
            ))}
          </ul>
        </div>
        <div className="billing-actions">
          {!billing.enabled ? null : active ? (
            owner ? (
              <form action="/api/billing/cancel" method="post">
                <button className="s-btn danger">Cancel subscription</button>
              </form>
            ) : (
              <p className="muted small">Only the workspace owner can change the plan.</p>
            )
          ) : owner ? (
            <form action="/api/billing/checkout" method="post">
              <button className="s-btn primary lg">
                <Icon name="card" size={18} /> {billing.status === "past_due" ? "Pay now" : `Subscribe · ${PLAN_LABEL}`}
              </button>
              <p className="muted small">You&apos;ll pay on Paystack&apos;s secure page by card, bank transfer or USSD.</p>
            </form>
          ) : (
            <p className="muted small">Ask your workspace owner to subscribe.</p>
          )}
        </div>
      </section>
    </div>
  );
}
