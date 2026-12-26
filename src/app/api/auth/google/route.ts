import { cookies } from "next/headers";
import { authorizeUrl, googleEnabled, newOAuthState, OAUTH_COOKIE } from "@/server/google";
import { appOrigin, safeNext } from "@/server/origin";

export async function GET(request: Request) {
  if (!googleEnabled()) return new Response("Google sign-in isn't set up.", { status: 404 });
  const origin = appOrigin(request);
  const state = newOAuthState(safeNext(new URL(request.url).searchParams.get("next")));
  (await cookies()).set(OAUTH_COOKIE, JSON.stringify(state), {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    path: "/api/auth/google",
    maxAge: 600,
  });
  return Response.redirect(authorizeUrl(origin, state), 302);
}
