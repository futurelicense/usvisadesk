import { cookies } from "next/headers";
import { isPlatform } from "@/lib/social";
import { hasSecretKey } from "@/server/secret-box";
import { PROVIDERS } from "@/server/social";
import { challengeFor, newSocialState, SOCIAL_COOKIE } from "@/server/social/oauth";
import { appOrigin, safeNext } from "@/server/origin";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

/** Starts connecting a YouTube channel, TikTok account or Instagram account to the workspace. */
export async function GET(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const origin = appOrigin(request);
  const { platform } = await params;
  const next = safeNext(new URL(request.url).searchParams.get("next"), "/workspace#connections");
  const back = (error: string) => Response.redirect(`${origin}${next.split("#")[0]}${next.includes("?") ? "&" : "?"}social_error=${encodeURIComponent(error)}#connections`, 302);
  const ctx = await apiWorkspace();
  if (!ctx) return Response.redirect(`${origin}/login?next=${encodeURIComponent(next)}`, 302);
  if (!isPlatform(platform)) return back("Unknown platform.");
  const provider = PROVIDERS[platform];
  if (!provider.configured() || !hasSecretKey()) return back(`Posting to ${platform} isn't set up on this server yet.`);
  const s = newSocialState(platform, next, ctx.workspace.id);
  (await cookies()).set(SOCIAL_COOKIE, JSON.stringify(s), {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    path: "/api/social",
    maxAge: 600,
  });
  return Response.redirect(provider.authorizeUrl(origin, s.state, challengeFor(s.verifier)), 302);
}
