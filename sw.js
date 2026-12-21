'use strict';
/* مِرْداد — Service Worker للعمل بدون إنترنت.
   يُخزّن ملفات التطبيق والنموذج ومكتبة ONNX عند أول زيارة ليعمل لاحقًا بلا شبكة. */

const APP = 'mirdad-app-v8';
const RUNTIME = 'mirdad-rt-v8';
const APP_FILES = [
  './',
  './index.html',
  './style.css?v=8',
  './app.js?v=8',
  './asr-worker.js?v=8',
  './quran-data.js',
  './quran-engine.js?v=3',
  './quran-helpers.js?v=8',
  './quran-match.js?v=8',
  './live-audio.js?v=8',
  './capture-worklet.js?v=8',
  './mushaf-index.js?v=8',
  './mushaf-view.js?v=8',
  './manifest.json'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(APP);
    await Promise.all(APP_FILES.map(url => cache.add(url).catch(() => null)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== APP && k !== RUNTIME && !k.startsWith('mirdad-quran-asr-')).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.hostname === 'huggingface.co' || url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com' || url.hostname === 'static-cdn.tarteel.ai') {
    e.respondWith(swr(req, RUNTIME));
    return;
  }

  if (url.origin === self.location.origin) {
    e.respondWith(cacheFirst(req));
    return;
  }
});

async function cacheFirst(req) {
  const cache = await caches.open(APP);
  const hit = await cache.match(req, { ignoreSearch: false }) || await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const shell = await cache.match('./index.html');
    if (shell) return shell;
    throw e;
  }
}

async function swr(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  const fetchPromise = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await fetchPromise) || new Response('offline', { status: 503 });
}
