// PCL Messenger service worker. It only handles push notifications: it caches nothing and never touches page requests.
// The browser wakes it when the server sends a push, even with no ERP tab open (Chrome, Edge, Firefox; Safari on Mac;
// on iPhone and iPad only once PCL Nexus is added to the Home Screen).
/* global self, clients */
'use strict';

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', event => { event.waitUntil(self.clients.claim()); });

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
