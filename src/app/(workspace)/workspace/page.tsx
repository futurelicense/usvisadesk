import type { Metadata } from "next";
import Link from "next/link";
import { LanesForm } from "@/components/forms/LanesForm";
import { PasskeyManager } from "@/components/forms/PasskeyManager";
import { ConnectedAccounts } from "@/components/social/ConnectedAccounts";
import { WorkspaceForm } from "@/components/forms/WorkspaceForm";
import { Icon } from "@/components/shell/icons";
import { PLAN_LABEL } from "@/lib/billing";
import { getBilling } from "@/server/billing";
import { listNiches, nicheSources } from "@/server/feed";
import { listPasskeys } from "@/server/passkeys";
import { isPlatform, PLATFORM_SHORT, PLATFORMS } from "@/lib/social";
import { hasSecretKey } from "@/server/secret-box";
import { PROVIDERS } from "@/server/social";
import { listAccounts } from "@/server/social/store";
import { followedSourceIds, MAX_LANES, requireWorkspace } from "@/server/workspace";
import "./settings.css";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ connected?: string; social_error?: string }> }) {
  const q = await searchParams;
  const ctx = await requireWorkspace("/workspace");
  const { workspace, niches, user } = ctx;
  const [followedIds, allNiches, passkeys, billing, socialAccounts] = await Promise.all([
    followedSourceIds(workspace.id),
    listNiches(),
    listPasskeys(user.id),
    getBilling(workspace.id),
    listAccounts(workspace.id),
  ]);
  const keyReady = hasSecretKey();
  const socialPlatforms = Object.fromEntries(
    PLATFORMS.map((p) => [p, { ready: keyReady && PROVIDERS[p].configured(), missing: keyReady ? PROVIDERS[p].missing() : "Set SOCIAL_TOKEN_KEY first." }]),
  ) as Record<(typeof PLATFORMS)[number], { ready: boolean; missing: string }>;
  const socialNotice =
    typeof q.social_error === "string"
      ? { tone: "warn" as const, text: q.social_error.slice(0, 300) }
      : isPlatform(q.connected)
        ? { tone: "ok" as const, text: `${PLATFORM_SHORT[q.connected]} connected. You can post to it from the Studio's Share step.` }
        : null;
  const followed = new Set(followedIds);
  const lanes = await Promise.all(
    niches.map(async (n) => ({
      id: n.id,
      name: n.name,
      sources: (await nicheSources(n.id)).map((s) => ({
        id: s.id,
        name: s.name,
        tier: s.tier,
        reference: s.connector === "reference",
        followed: followed.has(s.id),
        lastError: s.lastError,
      })),
    })),
  );

  const plan = !billing.enabled
    ? "Every feature is unlocked."
    : billing.status === "active" && billing.hasAccess
      ? `${PLAN_LABEL} · renews ${billing.currentPeriodEnd ? longDate(billing.currentPeriodEnd) : "monthly"}`
      : billing.status === "trialing" && billing.hasAccess
        ? `Free trial · ${billing.daysLeft} day${billing.daysLeft === 1 ? "" : "s"} left`
        : billing.hasAccess
          ? `Paid until ${billing.currentPeriodEnd ? longDate(billing.currentPeriodEnd) : "the end of this month"}`
          : "Your trial has ended";

  return (
    <div className="settings">
      <header className="page-head">
        <p className="s-eyebrow">Settings</p>
        <h1>{workspace.name}</h1>
        <p className="muted">
          Signed in as {user.email}
          {workspace.role === "owner" ? " · owner" : ""}
        </p>
      </header>

      <nav className="settings-nav" aria-label="Settings sections">
        <a href="#lanes">Industries</a>
        <a href="#sources">Sources</a>
        <a href="#brand">Brand</a>
        <a href="#connections">Connected accounts</a>
        <a href="#passkeys">Passkeys</a>
        <Link href="/billing">Plan</Link>
      </nav>

      <Link href="/billing" className="panel settings-plan">
        <span className="settings-plan-icon">
          <Icon name="card" />
        </span>
        <span>
          <strong>Plan and billing</strong>
          <small>{plan}</small>
        </span>
        <Icon name="chevron-right" />
      </Link>

      <LanesForm
        industries={allNiches.filter((n) => n.status === "active").map((n) => ({ id: n.id, name: n.name, description: n.description }))}
        current={niches.map((n) => n.id)}
        max={MAX_LANES}
      />

      <WorkspaceForm key={lanes.map((l) => l.id).join()} name={workspace.name} brand={workspace.brand} lanes={lanes} />

      <ConnectedAccounts initial={socialAccounts} platforms={socialPlatforms} notice={socialNotice} />

      <PasskeyManager initial={passkeys} />
    </div>
  );
}
