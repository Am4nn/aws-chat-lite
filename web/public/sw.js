// Shows chat-lite's push notifications and opens their page on a click. A plain script, served as is: a service
// worker is loaded by the browser on its own, outside the app's bundles.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Every push shows something, even one whose note can't be read: Safari revokes a subscription after a few pushes that
// show nothing, and Chrome shows a "site updated in the background" notice of its own.
const UNREADABLE = { title: "chat-lite", body: "", url: "/", tag: "chat-lite" };

self.addEventListener("push", (event) => event.waitUntil(show(noteOf(event.data))));

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(open(event.notification.data.url));
});

// The push service replaced or expired this browser's subscription. Without a new one saved, the server keeps sending
// to an endpoint that is gone and the device goes quiet until the app is next opened.
self.addEventListener("pushsubscriptionchange", (event) => event.waitUntil(resubscribe(event)));

function noteOf(data) {
  try {
    return data.json();
  } catch {
    return UNREADABLE;
  }
}

async function show(note) {
  if (await alreadyOnPage(note.url)) return;
  await self.registration.showNotification(note.title, {
    body: note.body, tag: note.tag, renotify: true, data: { url: note.url }, icon: "/icon", badge: "/icon",
  });
}

// Safari revokes a subscription after a few pushes that show nothing, so on Apple's push service one always shows.
async function alreadyOnPage(url) {
  const subscription = await self.registration.pushManager.getSubscription();
  if (subscription && new URL(subscription.endpoint).hostname.endsWith("push.apple.com")) return false;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return windows.some((w) => w.visibilityState === "visible" && new URL(w.url).pathname === url);
}

// The same server key as before, since the server signs every push with it.
async function resubscribe(event) {
  const subscription = event.newSubscription ?? await self.registration.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: event.oldSubscription?.options.applicationServerKey ?? await serverKey(),
  });
  await api("/bff/api/me/push", { method: "PUT", body: JSON.stringify(subscription.toJSON()) });
}

// The API sends the key base64url; it goes to subscribe as bytes, as the app sends it, since not every browser takes
// the string.
async function serverKey() {
  const { publicKey } = await (await api("/bff/api/push/key")).json();
  return Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

// The worker often runs with no tab open, after the ID token has expired, so a call refreshes it once, as the app does.
async function api(path, init = {}) {
  const send = () => fetch(path, { ...init, headers: { "content-type": "application/json" } });
  const res = await send();
  if (res.status !== 401) return res;
  const refreshed = await fetch("/bff/auth/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  return refreshed.ok ? send() : res;
}

// Only windows this worker controls can be navigated, so an uncontrolled tab is left alone and a new one opens.
async function open(url) {
  const [win] = await self.clients.matchAll({ type: "window" });
  if (!win) return self.clients.openWindow(url);
  await win.focus();
  return win.navigate(url);
}
