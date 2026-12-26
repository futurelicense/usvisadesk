import { BillingError, verifyCheckout } from "@/server/billing";
import { appOrigin } from "@/server/origin";
import { apiWorkspace } from "@/server/workspace";

/** Paystack sends the customer back here after checkout. */
export async function GET(request: Request) {
  const origin = appOrigin(request);
  const ctx = await apiWorkspace();
  if (!ctx) return Response.redirect(`${origin}/login?next=/billing`, 302);
  const reference = new URL(request.url).searchParams.get("reference") ?? "";
  try {
    if (await verifyCheckout(ctx, reference)) return Response.redirect(`${origin}/billing?paid=1`, 302);
  } catch (error) {
    if (error instanceof BillingError) return Response.redirect(`${origin}/billing?error=${encodeURIComponent(error.message)}`, 302);
  }
  return Response.redirect(`${origin}/billing?error=${encodeURIComponent("We couldn't confirm that payment. If you were charged, it will show here within a few minutes.")}`, 302);
}
