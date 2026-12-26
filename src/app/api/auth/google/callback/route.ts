import { cookies } from "next/headers";
import { startSession } from "@/server/auth";
import { exchangeCode, googleEnabled, OAUTH_COOKIE, userForGoogle, type OAuthState } from "@/server/google";
import { appOrigin } from "@/server/origin";

export async function GET(request: Request) {
  const origin = appOrigin(request);
  const fail = (message: string) => Response.redirect(`${origin}/login?error=${encodeURIComponent(message)}`, 302);
  if (!googleEnabled()) return fail("Google sign-in isn't set up.");

  const store = await cookies();
  const raw = store.get(OAUTH_COOKIE)?.value;
  store.delete({ name: OAUTH_COOKIE, path: "/api/auth/google" });
  const params = new URL(request.url).searchParams;
  let saved: OAuthState | null = null;
  try {
    saved = raw ? (JSON.parse(raw) as OAuthState) : null;
  } catch {
    saved = null;
  }
  const code = params.get("code");
  if (!saved || !code || params.get("state") !== saved.state) return fail("That sign-in link expired. Try again.");

  try {
    const profile = await exchangeCode(origin, code, saved.verifier);
    const userId = await userForGoogle(profile);
    await startSession(userId);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Google sign-in failed.");
  }
  return Response.redirect(`${origin}${saved.next}`, 302);
}
