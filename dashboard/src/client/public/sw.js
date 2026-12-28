// Small service worker: a page of our own when the phone or the network is away, and what happens when a notification is pressed.
const AWAY = '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>السيرفر ما يرد</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1315;color:#eaf2f1;font:16px/1.8 system-ui,Tahoma,sans-serif;text-align:center}div{padding:24px;max-width:26rem}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 20px;color:#becdcd}a{display:inline-block;padding:9px 20px;border-radius:8px;background:#f2e6cb;color:#18201e;font-weight:600;text-decoration:none}</style></head><body><div><h1>السيرفر ما يرد</h1><p>تأكد من النت عندك، وإن جوال السيرفر شغّال ومفكوك قفله بعد آخر تشغيل.</p><a href="">جرّب مرة ثانية</a></div></body></html>';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => { if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => new Response(AWAY, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }))); });
// an open dashboard comes to the front instead of a second one being opened
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => (list.length ? list[0].focus().then(c => c.navigate('/monitoring')).catch(() => undefined) : self.clients.openWindow('/monitoring'))));
});
