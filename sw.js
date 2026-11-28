try { importScripts('build-info.js'); } catch {}
const C = 'ecr-' + (self.BUILD_INFO?.id || 'dev');
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => Promise.allSettled(['./', 'index.html', 'app.js', 'build-info.js', 'manifest.webmanifest', 'icon.svg'].map(u => c.add(u))))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;   // never cache provider/API calls
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(C).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
