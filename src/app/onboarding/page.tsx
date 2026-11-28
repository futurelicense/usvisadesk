import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingForm } from "@/components/forms/OnboardingForm";
import { requireUser } from "@/server/auth";
import { listNiches, nicheSources } from "@/server/feed";
import { workspaceForUser } from "@/server/workspace";
import "../platform.css";

export const metadata: Metadata = { title: "Set up your workspace — USVisa Desk" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const user = await requireUser("/onboarding");
  if (await workspaceForUser(user.id)) redirect("/updates");

  const niches = await Promise.all(
    (await listNiches()).map(async (n) => ({
      id: n.id,
      name: n.name,
      description: n.description,
      sources: (await nicheSources(n.id)).map((s) => ({
        id: s.id,
        name: s.name,
        tier: s.tier,
        isDefault: s.isDefault,
        reference: s.connector === "reference",
      })),
    })),
  );

  return (
    <main className="page narrow">
      <header className="page-head">
        <h1>Set up your workspace</h1>
        <p className="muted">Pick the updates you follow and how your posts look.</p>
      </header>
      <OnboardingForm niches={niches} next={next} />
    </main>
  );
}
