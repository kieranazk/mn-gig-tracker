// Newest version when online, last saved version when not.
const CACHE = 'mn-14', FILES = ['./', 'app.css', 'app.js', 'store.js', 'shell.js', 'font.js', 'manifest.webmanifest', 'icons/icon-192-bw.png', 'icons/icon-512-bw.png', 'icons/mark.png', 'fonts/big-shoulders-display-latin-900-normal.woff2', 'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-400-italic.woff2', 'fonts/barlow-latin-600-normal.woff2'];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('mn-') && k !== CACHE) await caches.delete(k); await clients.claim(); })()));
addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), saved = await c.match(e.request, { ignoreSearch: true });
    if (saved && /\/(fonts|icons)\//.test(u.pathname)) return saved;
    const net = fetch(u.href, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (!saved) return net;
    net.catch(() => {});
    // On a weak signal, stop waiting after 4 seconds
    return Promise.race([net.then(r => r.ok ? r : saved).catch(() => saved), new Promise(ok => setTimeout(ok, 4000, saved))]);
  })());
});

// The daily sales notification. It arrives with show ids and counts; the band names are only on this phone.
addEventListener('push', e => e.waitUntil((async () => {
  let m = {}, names = {};
  try { m = e.data.json() || {}; } catch {}
  try { names = await (await (await caches.open('gig-names')).match('names')).json(); } catch {}
  const shows = Object.entries(m.by || {}).sort((a, b) => b[1] - a[1]).map(([id, n]) => names[id] && names[id] + ' ' + (n > 0 ? '+' : '') + n);
  const body = m.body || (shows.length && shows.every(Boolean) ? shows.join(', ') : 'Tap to see which shows.');
  await registration.showNotification(m.title || 'New ticket sales', { body, icon: 'icons/icon-192-bw.png', badge: 'icons/mark.png', tag: 'mn-sales', renotify: true });
})()));
addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = (await clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => c.url.startsWith(registration.scope));
    return open ? open.focus() : clients.openWindow(registration.scope);
  })());
});
