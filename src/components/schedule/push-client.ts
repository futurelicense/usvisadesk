/** Browser side of phone reminders: the service worker and its push subscription. */

export type PushState =
  | "unsupported" // No push in this browser.
  | "ios-install" // iPhone/iPad Safari: push needs Syntra on the Home Screen first.
  | "off" // The server has no VAPID keys yet.
  | "blocked" // The person denied notifications.
  | "ready" // Can be turned on.
  | "on";

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return navigator.serviceWorker.ready;
}

export async function pushState(): Promise<PushState> {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isIos() && !standalone() ? "ios-install" : "unsupported";
  const res = await fetch("/api/push", { cache: "no-store" }).catch(() => null);
  const info = res?.ok ? ((await res.json()) as { enabled: boolean; publicKey: string | null }) : null;
  if (!info?.enabled) return "off";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return "ready";
  const check = await fetch(`/api/push?endpoint=${encodeURIComponent(sub.endpoint)}`, { cache: "no-store" }).catch(() => null);
  const known = check?.ok ? ((await check.json()) as { subscribed: boolean }).subscribed : false;
  if (known) return "on";
  // Subscribed in the browser but not on the server (e.g. another account signed in): re-send it.
  const saved = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => null);
  return saved?.ok ? "on" : "ready";
}

/** Asks for permission and subscribes this device. Throws with a readable message. */
export async function enablePush(): Promise<void> {
  const res = await fetch("/api/push", { cache: "no-store" });
  const info = (await res.json()) as { enabled: boolean; publicKey: string | null };
  if (!info.enabled || !info.publicKey) throw new Error("Phone reminders aren't set up on this server yet.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications are blocked. Allow them for this site in your browser settings.");
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(info.publicKey) });
    } catch {
      // Private windows and some browsers refuse without saying why.
      throw new Error("This browser wouldn't sign up for reminders. Private windows can't; try a normal window, or use “Add to calendar” on a plan.");
    }
  }
  const saved = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
  if (!saved.ok) {
    const data = (await saved.json().catch(() => null)) as { error?: string } | null;
    await sub.unsubscribe().catch(() => null);
    throw new Error(data?.error ?? "Couldn't turn on reminders. Try again.");
  }
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await fetch("/api/push", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => null);
  await sub.unsubscribe().catch(() => null);
}

export async function sendTestPush(): Promise<string> {
  const res = await fetch("/api/push/test", { method: "POST" });
  const data = (await res.json().catch(() => null)) as { sent?: number; error?: string } | null;
  if (!res.ok) throw new Error(data?.error ?? "The test didn't go through.");
  return data?.sent ? "Test sent. It should arrive in a few seconds." : "No device got it. Turn reminders off and on again.";
}
