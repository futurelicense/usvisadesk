import { cookies } from "next/headers";
import { isPlatform, PLATFORM_SHORT } from "@/lib/social";
import { appOrigin } from "@/server/origin";
import { PROVIDERS } from "@/server/social";
import { SOCIAL_COOKIE, type SocialOAuthState } from "@/server/social/oauth";
import { appFor } from "@/server/social/apps";
import { saveAccount } from "@/server/social/store";
import { apiWorkspace } from "@/server/workspace";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const origin = appOrigin(request);
  const { platform } = await params;
  const store = await cookies();
  const raw = store.get(SOCIAL_COOKIE)?.value;
  store.delete({ name: SOCIAL_COOKIE, path: "/api/social" });
  let saved: SocialOAuthState | null = null;
  try {
    saved = raw ? (JSON.parse(raw) as SocialOAuthState) : null;
  } catch {
    saved = null;
  }
  const next = saved?.next ?? "/workspace#connections";
  const to = (key: string, value: string) => {
    const [path] = next.split("#");
    return Response.redirect(`${origin}${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}#connections`, 302);
  };

  const q = new URL(request.url).searchParams;
  if (q.get("error")) return to("social_error", q.get("error_description") || "The connection was cancelled.");
  const ctx = await apiWorkspace();
  if (!ctx) return Response.redirect(`${origin}/login`, 302);
  const code = q.get("code");
  if (!saved || !isPlatform(platform) || saved.platform !== platform || !code || q.get("state") !== saved.state || saved.workspaceId !== ctx.workspace.id)
    return to("social_error", "That link expired. Try connecting again.");

  // The keys may have changed while the person was away signing in.
  const app = await appFor(ctx.workspace.id, platform);
  if (!app || app.creds.id !== saved.clientId) return to("social_error", "The app's keys changed while you were signing in. Try connecting again.");

  try {
    const { tokens, profile } = await PROVIDERS[platform].exchange(app.creds, origin, code, saved.verifier);
    await saveAccount(ctx, platform, tokens, profile, app.own);
  } catch (err) {
    return to("social_error", err instanceof Error ? err.message : `Couldn't connect ${PLATFORM_SHORT[platform]}.`);
  }
  return to("connected", platform);
}
