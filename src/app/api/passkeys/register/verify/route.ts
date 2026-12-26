import { isSameOrigin } from "@/lib/request";
import { getCurrentUser } from "@/server/auth";
import { appOrigin } from "@/server/origin";
import { finishRegistration, listPasskeys } from "@/server/passkeys";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { response?: unknown; name?: unknown } | null;
  try {
    const ok = await finishRegistration(user, appOrigin(request), body?.response as never, String(body?.name ?? ""));
    if (!ok) return Response.json({ error: "That passkey couldn't be added. Try again." }, { status: 400 });
  } catch {
    return Response.json({ error: "That passkey couldn't be added. Try again." }, { status: 400 });
  }
  // The newest passkey is the one just added.
  const [passkey] = await listPasskeys(user.id);
  return Response.json({ ok: true, passkey });
}
