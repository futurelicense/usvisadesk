/**
 * The site's public address, for links that leave and come back (OAuth, payments, passkeys).
 * APP_URL wins; otherwise it's taken from the request, as the host forwarded it.
 */
export function appOrigin(request: Request): string {
  const configured = process.env.APP_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

/** Only local paths, so a crafted link can't send people to another site after sign-in. */
export function safeNext(value: unknown, fallback = "/updates"): string {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}
