// Service Worker für Benachrichtigungen, ausgeliefert unter /sw.js (siehe push.py).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { data = { body: event.data?.text() }; }
  // iOS entzieht die Erlaubnis, wenn auf eine Meldung nichts angezeigt wird.
  event.waitUntil(self.registration.showNotification(data.title || "Sommercamp", {
    body: data.body || "",
    icon: "/static/icons/icon-192.png?v=2",
    badge: "/static/icons/badge-96.png",
    tag: data.tag || undefined,
    data: { screen: data.screen || "home" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const screen = event.notification.data?.screen || "home";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!windows.length) return self.clients.openWindow(`/?screen=${screen}`);
    const client = windows.find((w) => w.focused) || windows[0];
    await client.focus();
    client.postMessage({ screen });
  })());
});
