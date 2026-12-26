import { isSameOrigin } from "@/lib/request";
import { appOrigin } from "@/server/origin";
import { authenticationOptions } from "@/server/passkeys";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  return Response.json(await authenticationOptions(appOrigin(request)));
}
