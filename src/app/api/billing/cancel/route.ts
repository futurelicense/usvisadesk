import { isSameOrigin } from "@/lib/request";
import { BillingError, cancelSubscription } from "@/server/billing";
import { appOrigin } from "@/server/origin";
import { apiWorkspace } from "@/server/workspace";

export async function POST(request: Request) {
  const origin = appOrigin(request);
  if (!isSameOrigin(request)) return new Response("Forbidden.", { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return Response.redirect(`${origin}/login?next=/billing`, 303);
  if (ctx.workspace.role !== "owner") return Response.redirect(`${origin}/billing?error=${encodeURIComponent("Only the workspace owner can cancel.")}`, 303);
  try {
    await cancelSubscription(ctx);
  } catch (error) {
    const message = error instanceof BillingError ? error.message : "Couldn't cancel. Try again.";
    return Response.redirect(`${origin}/billing?error=${encodeURIComponent(message)}`, 303);
  }
  return Response.redirect(`${origin}/billing?canceled=1`, 303);
}
