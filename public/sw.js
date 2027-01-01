/* Syntra service worker: post reminders only. It doesn't cache pages or handle requests. */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Pushes carry no content. The reminders are fetched with the person's own session.
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let reminders = [];
      try {
        const res = await fetch("/api/push/pending", { credentials: "same-origin", cache: "no-store" });
        if (res.ok) reminders = (await res.json()).reminders || [];
      } catch {
        // Offline or signed out: fall through to the short note.
      }
      if (!reminders.length) {
        await self.registration.showNotification("Syntra reminders are on", {
          body: "You'll get a nudge here when a planned post is due.",
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          tag: "syntra-reminder",
          data: { url: "/library?show=planned" },
        });
        return;
      }
      for (const r of reminders) {
        await self.registration.showNotification(r.title, {
          body: r.body,
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          // One notification per plan, even if several pushes arrive.
          tag: `plan-${r.id}`,
          renotify: false,
          requireInteraction: true,
          data: { url: r.url },
        });
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/library?show=planned", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin && "navigate" in w) {
          await w.focus();
          return w.navigate(url);
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
