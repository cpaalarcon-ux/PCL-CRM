// PCL Nexus service worker: Messenger push notifications, and the "You are offline" screen.
// It stores that one screen and nothing else. No page, script, client record or server answer is ever kept on the device, and
// requests to the ERP server never pass through here.
// The browser wakes it when the server sends a push, even with no ERP tab open (Chrome, Edge, Firefox; Safari on Mac;
// on iPhone and iPad only once PCL Nexus is added to the Home Screen).
/* global self, clients */
'use strict';

const OFFLINE_CACHE = 'pcl-nexus-offline-screen';
const OFFLINE_PAGE = '/staff-offline.html';
const OFFLINE_FILES = [OFFLINE_PAGE, '/staff-offline.css', '/staff-offline.js', '/assets/pcl-nexus-app-192.png'];
const pathOf = url => new URL(url, self.location.origin).pathname;
// Only the staff workspace gets the offline screen. The public letter pages keep the browser's own message.
const STAFF_PAGE = /^\/(?:staff(?:-pilot)?(?:\.html)?)?$/;

// Kept under the plain path, as a fresh copy: the host answers "page.html" with a redirect, and a browser refuses
// to show a stored redirect as a page.
async function storeOfflineScreen() {
  const cache = await caches.open(OFFLINE_CACHE);
  await Promise.all(OFFLINE_FILES.map(async file => {
    const response = await fetch(file, {cache: 'no-store'});
    if (!response.ok) throw new Error('Offline screen file not available');
    await cache.put(pathOf(file), new Response(await response.blob(), {headers: {'Content-Type': response.headers.get('Content-Type') || ''}}));
  }));
}

self.addEventListener('install', event => {
  self.skipWaiting();
  // Push notifications must keep working even if the offline screen could not be stored.
  event.waitUntil(storeOfflineScreen().catch(() => {}));
});
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const page = request.mode === 'navigate' && STAFF_PAGE.test(url.pathname);
  if (!page && !(request.mode !== 'navigate' && OFFLINE_FILES.some(file => pathOf(file) === url.pathname))) return;
  // Always the network first; the stored screen is used only when there is no answer at all.
  event.respondWith(fetch(request).catch(async error => {
    const stored = await caches.match(page ? pathOf(OFFLINE_PAGE) : url.pathname, {cacheName: OFFLINE_CACHE});
    if (stored) return stored;
    throw error;
  }));
});

const ICON = 'assets/pcl-nexus-icon-128.png';
const BADGE = 'assets/pcl-nexus-favicon.png';
const scoped = path => new URL(path, self.registration.scope).href;
const windows = () => clients.matchAll({type: 'window', includeUncontrolled: true});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {body: event.data ? event.data.text() : ''}; }
  event.waitUntil((async () => {
    const open = await windows();
    // The ERP is in front of the person: the page plays its own soft tone and shows its own pop-up, so no system notification.
    const front = open.find(w => w.focused && w.visibilityState === 'visible');
    if (front) { front.postMessage({type: 'pcl-push', channel_id: data.channel_id || null}); return; }
    await self.registration.showNotification(data.title || 'PCL Messenger', {
      body: data.body || 'New message',
      icon: scoped(ICON),
      badge: scoped(BADGE),
      // One notification per chat: a newer message replaces the older one and alerts again.
      tag: data.tag || 'pcl-messenger',
      renotify: true,
      // A Social (WhatsApp, Facebook, Instagram) notification also carries social_id; chat notifications keep their original shape.
      data: data.social_id ? {url: data.url || './', channel_id: null, social_id: data.social_id} : {url: data.url || './', channel_id: data.channel_id || null}
    });
  })());
});

// Reuse an open ERP tab: bring it forward and ask it to open the chat. Otherwise open the ERP at that chat.
async function openChat({url, channel_id: channelId, social_id: socialId = null} = {}) {
  const target = new URL(url || './', self.registration.scope);
  const open = await windows();
  const tab = open.find(w => new URL(w.url).pathname === target.pathname) || open[0];
  if (tab) {
    try { await tab.focus(); } catch { /* Some browsers refuse focus; the chat still opens. */ }
    tab.postMessage(socialId ? {type: 'pcl-open-chat', channel_id: channelId, social_id: socialId} : {type: 'pcl-open-chat', channel_id: channelId});
    return 'tab';
  }
  if (target.origin === self.location.origin) { await clients.openWindow(target.href); return 'window'; }
  return 'refused';
}
// Kept reachable so the automated browser check can run the click path (a test cannot click a system notification).
self.pclOpenChat = openChat;

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(openChat(event.notification.data || {}));
});

// The browser replaced or dropped the subscription (keys rotated, data cleared). The worker has no sign-in, so it subscribes again
// with the same server key and asks any open ERP tab to send the new address to the server; the next sign-in does the same.
// The old address stops working and the server removes it at the next send.
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    try {
      const key = event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey;
      if (key && !event.newSubscription) await self.registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
    } catch { /* The page subscribes again on its next load. */ }
    for (const w of await windows()) w.postMessage({type: 'pcl-push-resync'});
  })());
});
