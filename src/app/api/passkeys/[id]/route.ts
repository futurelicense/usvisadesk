import { isSameOrigin } from "@/lib/request";
import { getCurrentUser } from "@/server/auth";
import { deletePasskey } from "@/server/passkeys";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  return (await deletePasskey(user.id, id)) ? Response.json({ ok: true }) : Response.json({ error: "Not found." }, { status: 404 });
}
