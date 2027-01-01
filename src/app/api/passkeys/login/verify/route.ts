import { isSameOrigin } from "@/lib/request";
import { startSession, SuspendedError } from "@/server/auth";
import { appOrigin, safeNext } from "@/server/origin";
import { finishAuthentication } from "@/server/passkeys";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { response?: unknown; next?: unknown } | null;
  let userId: string | null = null;
  try {
    userId = await finishAuthentication(appOrigin(request), body?.response as never);
  } catch {
    userId = null;
  }
  if (!userId) return Response.json({ error: "That passkey wasn't recognized." }, { status: 401 });
  try {
    await startSession(userId);
  } catch (err) {
    if (err instanceof SuspendedError) return Response.json({ error: err.message }, { status: 403 });
    throw err;
  }
  return Response.json({ next: safeNext(body?.next) });
}
