import { handleWebhook, validWebhookSignature } from "@/server/billing";

/** Paystack calls this. Only requests signed with the secret key are acted on. */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!validWebhookSignature(raw, request.headers.get("x-paystack-signature"))) {
    return new Response("Invalid signature.", { status: 401 });
  }
  try {
    await handleWebhook(JSON.parse(raw));
  } catch (error) {
    console.error("billing webhook failed", error);
    return new Response("Failed.", { status: 500 }); // Paystack retries.
  }
  return new Response("ok");
}
