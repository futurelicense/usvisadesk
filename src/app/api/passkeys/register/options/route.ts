import { isSameOrigin } from "@/lib/request";
import { getCurrentUser } from "@/server/auth";
import { appOrigin } from "@/server/origin";
import { registrationOptions } from "@/server/passkeys";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  return Response.json(await registrationOptions(user, appOrigin(request)));
}
