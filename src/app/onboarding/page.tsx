import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/forms/AuthFrame";
import { OnboardingForm, type IndustryOption } from "@/components/forms/OnboardingForm";
import { requireUser } from "@/server/auth";
import { listNiches, nicheSources } from "@/server/feed";
import { workspaceForUser } from "@/server/workspace";
import "../platform.css";
import "../studio/studio.css";
import "./onboarding.css";

export const metadata: Metadata = { title: "Set up your desk" };
export const dynamic = "force-dynamic";

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const user = await requireUser("/onboarding");
  if (await workspaceForUser(user.id)) redirect("/updates");

  const industries: IndustryOption[] = await Promise.all(
    (await listNiches()).map(async (n) => ({
      id: n.id,
      name: n.name,
      description: n.description,
      topics: n.topics.filter((t) => t.keywords.length).map((t) => t.label),
      settings: n.settings,
      sources: (await nicheSources(n.id)).map((s) => ({
        id: s.id,
        name: s.name,
        tier: s.tier,
        isDefault: s.isDefault,
        reference: s.connector === "reference",
        host: s.connector === "federal_register" ? "federalregister.gov" : host(s.url),
      })),
    })),
  );

  return (
    <AuthFrame aside={<span className="a-home s-mono">Setup · about a minute</span>}>
      <div className="onboarding">
        <OnboardingForm industries={industries} next={next} userName={user.name} />
      </div>
    </AuthFrame>
  );
}
