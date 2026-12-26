import { isSameOrigin } from "@/lib/request";
import { billingEnabled, BillingError, startCheckout } from "@/server/billing";
import { appOrigin } from "@/server/origin";
import { apiWorkspace } from "@/server/workspace";

export async function POST(request: Request) {
  const origin = appOrigin(request);
  if (!isSameOrigin(request)) return new Response("Forbidden.", { status: 403 });
  const ctx = await apiWorkspace();
  if (!ctx) return Response.redirect(`${origin}/login?next=/billing`, 303);
  if (!billingEnabled()) return Response.redirect(`${origin}/billing`, 303);
  try {
    return Response.redirect(await startCheckout(ctx, origin), 303);
  } catch (error) {
    const message = error instanceof BillingError ? error.message : "The payment page couldn't be opened.";
    return Response.redirect(`${origin}/billing?error=${encodeURIComponent(message)}`, 303);
  }
}
